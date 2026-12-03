package io.papermc.paper;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetSocketAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Semaphore;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Single-port TCP multiplexer for the allocated Pterodactyl port.
 *
 * Minecraft Java handshakes are forwarded to the loopback Minecraft server.
 * HTTP requests are forwarded to the loopback Node panel. WebSocket upgrades
 * and TLS ClientHello messages are forwarded to the Node proxy entry port,
 * falling back to the panel port when the proxy entry is not running.
 */
public final class PortMux {

    private static final int MAX_SNIFF_BYTES = 16384;
    private static final int CONNECT_RETRY_MILLIS = 180_000;
    private static final AtomicBoolean STARTED = new AtomicBoolean(false);
    private static final Semaphore CONNECTIONS = new Semaphore(1024);
    private static final ExecutorService EXECUTOR = Executors.newCachedThreadPool(runnable -> {
        Thread thread = new Thread(runnable, "PortMux-Connection");
        thread.setDaemon(true);
        return thread;
    });

    private PortMux() {
    }

    public static void start(int listenPort, int minecraftPort, int panelPort, int proxyPort) {
        if (!STARTED.compareAndSet(false, true)) {
            return;
        }
        Thread acceptThread = new Thread(() -> acceptLoop(listenPort, minecraftPort, panelPort, proxyPort), "PortMux-Accept");
        acceptThread.setDaemon(true);
        acceptThread.start();
    }

    private static void acceptLoop(int listenPort, int minecraftPort, int panelPort, int proxyPort) {
        try (ServerSocket serverSocket = new ServerSocket()) {
            serverSocket.setReuseAddress(true);
            serverSocket.bind(new InetSocketAddress("0.0.0.0", listenPort), 256);
            while (true) {
                Socket client = serverSocket.accept();
                if (!CONNECTIONS.tryAcquire()) {
                    closeQuietly(client);
                    continue;
                }
                EXECUTOR.execute(() -> {
                    try {
                        handle(client, minecraftPort, panelPort, proxyPort);
                    } finally {
                        CONNECTIONS.release();
                    }
                });
            }
        } catch (IOException ignored) {
            STARTED.set(false);
        }
    }

    private static void handle(Socket client, int minecraftPort, int panelPort, int proxyPort) {
        Socket upstream = null;
        try {
            client.setTcpNoDelay(true);
            client.setSoTimeout(10_000);
            byte[] initial = readInitial(client.getInputStream());
            if (initial.length == 0) {
                closeQuietly(client);
                return;
            }
            client.setSoTimeout(0);

            int[] targets = classify(initial, minecraftPort, panelPort, proxyPort);
            upstream = connectWithRetry(targets);
            if (upstream == null) {
                closeQuietly(client);
                return;
            }
            upstream.setTcpNoDelay(true);
            OutputStream upstreamOut = upstream.getOutputStream();
            upstreamOut.write(initial);
            upstreamOut.flush();

            Socket upstreamSocket = upstream;
            EXECUTOR.execute(() -> pump(client, upstreamSocket));
            pump(upstreamSocket, client);
        } catch (IOException ignored) {
            closeQuietly(client);
            closeQuietly(upstream);
        }
    }

    private static byte[] readInitial(InputStream input) throws IOException {
        ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        byte[] chunk = new byte[4096];
        while (buffer.size() < MAX_SNIFF_BYTES) {
            int read = input.read(chunk, 0, Math.min(chunk.length, MAX_SNIFF_BYTES - buffer.size()));
            if (read < 0) {
                break;
            }
            buffer.write(chunk, 0, read);
            if (!needsMore(buffer.toByteArray())) {
                break;
            }
        }
        return buffer.toByteArray();
    }

    private static boolean needsMore(byte[] data) {
        if (data.length == 0) {
            return true;
        }
        if (isHttpPrefix(data)) {
            String head = new String(data, StandardCharsets.ISO_8859_1);
            return !head.contains("\r\n\r\n") && !head.contains("\n\n");
        }
        int[] packetLength = readVarInt(data, 0);
        if (packetLength != null) {
            int total = packetLength[1] + packetLength[0];
            return total > data.length && total <= MAX_SNIFF_BYTES;
        }
        return data.length < 5;
    }

    private static int[] classify(byte[] data, int minecraftPort, int panelPort, int proxyPort) {
        if (data.length > 0 && (data[0] & 0xFF) == 0xFE) {
            return new int[] {minecraftPort};
        }
        if (data.length >= 2 && (data[0] & 0xFF) == 0x16 && (data[1] & 0xFF) == 0x03) {
            // Reality/direct TLS cores listen on the internal direct port;
            // fall back to the proxy entry when no direct core is running.
            return new int[] {8443, proxyPort, panelPort};
        }
        if (isHttp(data)) {
            String head = new String(data, StandardCharsets.ISO_8859_1).toLowerCase(Locale.ROOT);
            if (head.contains("\r\nupgrade:") || head.contains("\nupgrade:")) {
                return new int[] {proxyPort, panelPort};
            }
            return new int[] {panelPort};
        }
        if (isMinecraftHandshake(data)) {
            return new int[] {minecraftPort};
        }
        return new int[] {panelPort};
    }

    private static boolean isHttpPrefix(byte[] data) {
        String prefix = new String(data, StandardCharsets.ISO_8859_1);
        String[] methods = {"GET ", "POST ", "PUT ", "DELETE ", "HEAD ", "OPTIONS ", "PATCH ", "CONNECT ", "TRACE "};
        for (String method : methods) {
            if (method.startsWith(prefix) || prefix.startsWith(method)) {
                return true;
            }
        }
        return false;
    }

    private static boolean isHttp(byte[] data) {
        String prefix = new String(data, StandardCharsets.ISO_8859_1);
        String[] methods = {"GET ", "POST ", "PUT ", "DELETE ", "HEAD ", "OPTIONS ", "PATCH ", "CONNECT ", "TRACE "};
        for (String method : methods) {
            if (prefix.startsWith(method)) {
                return true;
            }
        }
        return false;
    }

    private static boolean isMinecraftHandshake(byte[] data) {
        int[] packetLength = readVarInt(data, 0);
        if (packetLength == null || packetLength[0] <= 0 || packetLength[0] > MAX_SNIFF_BYTES) {
            return false;
        }
        int offset = packetLength[1];
        int[] packetId = readVarInt(data, offset);
        if (packetId == null || packetId[0] != 0) {
            return false;
        }
        offset += packetId[1];
        int[] protocol = readVarInt(data, offset);
        if (protocol == null || protocol[0] <= 0 || protocol[0] > 10000) {
            return false;
        }
        offset += protocol[1];
        int[] addressLength = readVarInt(data, offset);
        if (addressLength == null || addressLength[0] < 0 || addressLength[0] > 1024) {
            return false;
        }
        offset += addressLength[1] + addressLength[0];
        if (offset + 2 > data.length) {
            return false;
        }
        offset += 2;
        int[] nextState = readVarInt(data, offset);
        return nextState != null && (nextState[0] == 1 || nextState[0] == 2);
    }

    private static int[] readVarInt(byte[] data, int offset) {
        int value = 0;
        int bytes = 0;
        while (offset + bytes < data.length && bytes < 5) {
            int current = data[offset + bytes] & 0xFF;
            value |= (current & 0x7F) << (7 * bytes);
            bytes++;
            if ((current & 0x80) == 0) {
                return new int[] {value, bytes};
            }
        }
        return null;
    }

    private static Socket connectWithRetry(int[] targetPorts) {
        long deadline = System.currentTimeMillis() + CONNECT_RETRY_MILLIS;
        while (System.currentTimeMillis() < deadline) {
            for (int targetPort : targetPorts) {
                Socket socket = new Socket();
                try {
                    socket.connect(new InetSocketAddress("127.0.0.1", targetPort), 1000);
                    return socket;
                } catch (IOException ignored) {
                    closeQuietly(socket);
                }
            }
            try {
                Thread.sleep(500L);
            } catch (InterruptedException ignored) {
                Thread.currentThread().interrupt();
                return null;
            }
        }
        return null;
    }

    private static void pump(Socket from, Socket to) {
        byte[] buffer = new byte[16384];
        try {
            InputStream input = from.getInputStream();
            OutputStream output = to.getOutputStream();
            int read;
            while ((read = input.read(buffer)) >= 0) {
                if (read == 0) {
                    continue;
                }
                output.write(buffer, 0, read);
                output.flush();
            }
            try {
                to.shutdownOutput();
            } catch (IOException ignored) {
            }
        } catch (IOException ignored) {
            closeQuietly(from);
            closeQuietly(to);
        }
    }

    private static void closeQuietly(Socket socket) {
        if (socket != null) {
            try {
                socket.close();
            } catch (IOException ignored) {
            }
        }
    }
}
