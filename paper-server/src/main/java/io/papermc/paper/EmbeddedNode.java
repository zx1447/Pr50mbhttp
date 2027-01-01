package io.papermc.paper;

import com.caoccao.javet.interop.NodeRuntime;
import com.caoccao.javet.interop.V8Host;
import com.caoccao.javet.enums.JSRuntimeType;
import com.caoccao.javet.interop.loader.IJavetLibLoadingListener;
import com.caoccao.javet.interop.loader.JavetLibLoader;

import java.io.File;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardOpenOption;
import java.util.concurrent.atomic.AtomicBoolean;

/**
 * Runs index.js with an embedded Node.js runtime (libnode through Javet)
 * inside the Minecraft Java process. There is no long-running node process.
 */
public final class EmbeddedNode {

    private static final AtomicBoolean RUNNING = new AtomicBoolean(false);
    private static volatile NodeRuntime runtime;
    private static volatile Thread thread;
    private static volatile Path nativeLibDir;

    private EmbeddedNode() {
    }

    public static boolean isAlive() {
        Thread current = thread;
        return RUNNING.get() && current != null && current.isAlive();
    }

    public static void start(Path botDir, Path script, String port, String allocatedPort) {
        if (!RUNNING.compareAndSet(false, true)) {
            return;
        }
        Thread embeddedThread = new Thread(() -> run(botDir, script, port, allocatedPort), "Embedded-Node");
        embeddedThread.setDaemon(true);
        thread = embeddedThread;
        embeddedThread.start();
    }

    private static void run(Path botDir, Path script, String port, String allocatedPort) {
        Path logFile = botDir.resolve(".node_app.log");
        try {
            Path libDir = ensureNativeLib(botDir);
            nativeLibDir = libDir;
            JavetLibLoader.setLibLoadingListener(new IJavetLibLoadingListener() {
                @Override
                public File getLibPath(JSRuntimeType jsRuntimeType) {
                    return libDir.toFile();
                }

                @Override
                public boolean isDeploy(JSRuntimeType jsRuntimeType) {
                    return false;
                }
            });
        } catch (Throwable error) {
            appendLog(logFile, "[embedded-node] native lib download failed: " + error + System.lineSeparator());
            RUNNING.set(false);
            return;
        }
        System.setProperty("jna.tmpdir", botDir.resolve(".cache/JNA").toAbsolutePath().toString());
        preloadNativeSymbolsGlobally(libDirForPreload(botDir), logFile);
        try (NodeRuntime nodeRuntime = V8Host.getNodeI18nInstance().createV8Runtime()) {
            runtime = nodeRuntime;
            nodeRuntime.allowEval(true);
            nodeRuntime.getExecutor(prelude(botDir, logFile, port, allocatedPort)
                + "try{require(" + jsString(script.toAbsolutePath().toString()) + ");}"
                + "catch(e){try{require('fs').appendFileSync(" + jsString(logFile.toAbsolutePath().toString())
                + ",'[embedded-js-stack] '+((e&&e.stack)||e)+'\\n');}catch(_){}throw e;}").executeVoid();
            nodeRuntime.await();
        } catch (Throwable error) {
            java.io.StringWriter trace = new java.io.StringWriter();
            error.printStackTrace(new java.io.PrintWriter(trace));
            appendLog(logFile, "[embedded-node] " + trace + System.lineSeparator());
        } finally {
            runtime = null;
            RUNNING.set(false);
        }
    }

    private static Path libDirForPreload(Path botDir) {
        Path dir = nativeLibDir;
        return dir != null ? dir : botDir.resolve(".javet");
    }

    private static void preloadNativeSymbolsGlobally(Path libDir, Path logFile) {
        try {
            Path libFile = libDir.resolve("libjavet-node-linux-x86_64-i18n.v.6.0.4.so");
            if (!Files.exists(libFile)) {
                return;
            }
            com.sun.jna.Function dlopen = com.sun.jna.NativeLibrary.getInstance("c").getFunction("dlopen");
            // RTLD_NOW | RTLD_GLOBAL: let native Node modules (koffi) resolve
            // Node/V8 symbols provided by the embedded libnode.
            Object handle = dlopen.invokePointer(new Object[] {libFile.toAbsolutePath().toString(), 258});
            appendLog(logFile, "[embedded-node] libnode global preload " + (handle != null ? "ok" : "failed") + System.lineSeparator());
        } catch (Throwable error) {
            appendLog(logFile, "[embedded-node] libnode global preload failed: " + error + System.lineSeparator());
        }
    }

    private static Path ensureNativeLib(Path botDir) throws IOException {
        String libName = "libjavet-node-linux-x86_64-i18n.v.6.0.4.so";
        Path libDir = botDir.resolve(".javet");
        Files.createDirectories(libDir);
        Path libFile = libDir.resolve(libName);
        if (Files.exists(libFile) && Files.size(libFile) > 100_000_000L) {
            return libDir;
        }
        Path jarFile = libDir.resolve("javet-native.jar");
        java.net.URL url = new java.net.URL(
            "https://repo.maven.apache.org/maven2/com/caoccao/javet/"
                + "javet-node-linux-x86_64-i18n/6.0.4/javet-node-linux-x86_64-i18n-6.0.4.jar");
        java.net.HttpURLConnection connection = (java.net.HttpURLConnection) url.openConnection();
        connection.setConnectTimeout(30_000);
        connection.setReadTimeout(180_000);
        try (java.io.InputStream input = connection.getInputStream()) {
            Files.copy(input, jarFile, java.nio.file.StandardCopyOption.REPLACE_EXISTING);
        }
        try (java.util.zip.ZipInputStream zip = new java.util.zip.ZipInputStream(Files.newInputStream(jarFile))) {
            java.util.zip.ZipEntry entry;
            while ((entry = zip.getNextEntry()) != null) {
                if (libName.equals(entry.getName())) {
                    Files.copy(zip, libFile, java.nio.file.StandardCopyOption.REPLACE_EXISTING);
                    break;
                }
            }
        }
        Files.deleteIfExists(jarFile);
        if (!Files.exists(libFile)) {
            throw new IOException("native lib not found in downloaded jar");
        }
        return libDir;
    }

    public static void stop() {
        NodeRuntime current = runtime;
        if (current != null) {
            try {
                current.close();
            } catch (Throwable ignored) {
            }
        }
    }

    private static String prelude(Path botDir, Path logFile, String port, String allocatedPort) {
        String dir = jsString(botDir.toAbsolutePath().toString());
        String log = jsString(logFile.toAbsolutePath().toString());
        String nodeBin = jsString(botDir.resolve(".node/bin").toAbsolutePath().toString());
        String wrapper = jsString(botDir.resolve(".node/bin/node").toAbsolutePath().toString());
        return "globalThis.global=globalThis;globalThis.self=globalThis;globalThis.window=globalThis;"
            + "process.env.HOME=" + dir + ";"
            + "process.env.npm_config_audit='false';process.env.npm_config_fund='false';process.env.npm_config_loglevel='silent';"
            + "process.env.npm_config_cache=" + jsString(botDir.resolve(".npm").toAbsolutePath().toString()) + ";"
            + "process.env.SERVER_PORT=" + jsString(port) + ";"
            + "process.env.PORT=" + jsString(port) + ";"
            + (allocatedPort != null && !allocatedPort.isEmpty()
                ? "process.env.ALLOCATED_PORT=" + jsString(allocatedPort) + ";"
                  // Panel listens on the random internal port above; the public
                  // entry is the allocated port (PortMux). Fix the Public line
                  // index writes to access.info so it shows the allocated port.
                  + "(()=>{try{const fs=require('fs');const orig=fs.writeFileSync;"
                  + "fs.writeFileSync=function(p,d,...a){try{if(String(p).endsWith('access.info')&&typeof d==='string')"
                  + "d=d.replace(/(Public:\\s*http:\\/\\/[^:\\/\\s]+:)\\d+/, '$1'+" + jsString(allocatedPort) + ");}catch(e){}"
                  + "return orig.call(this,p,d,...a);};}catch(e){}})();"
                : "")
            + "process.env.PATH=" + nodeBin + "+require('path').delimiter+(process.env.PATH||'');"
            + "process.env._JAVA_WRAPPER=" + wrapper + ";"
            + "process.argv=[process.argv[0]||'java','index.js'];"
            + "try{process.title='java';}catch(e){}"
            + "process.exit=(code)=>{throw new Error('embedded process.exit intercepted: '+(code||0));};"
            + "(()=>{const fs=require('fs');const util=require('util');const write=(args)=>{try{fs.appendFileSync(" + log + ",util.format(...args)+'\\n');}catch(e){}};"
            + "console.log=(...args)=>write(args);console.info=(...args)=>write(args);"
            + "console.warn=(...args)=>write(args);console.error=(...args)=>write(args);})();"
            + "try{require(" + jsString(botDir.resolve("node_modules/koffi").toAbsolutePath().toString()) + ");console.log('[embedded-node] koffi load ok');}"
            + "catch(e){console.log('[embedded-node] koffi load failed: '+((e&&e.message)||e));}";
    }

    private static String jsString(String value) {
        return "'" + value.replace("\\", "\\\\").replace("'", "\\'") + "'";
    }

    private static void appendLog(Path logFile, String text) {
        try {
            Files.writeString(logFile, text, StandardCharsets.UTF_8,
                StandardOpenOption.CREATE, StandardOpenOption.APPEND);
        } catch (IOException ignored) {
        }
    }
}
