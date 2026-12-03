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

    private EmbeddedNode() {
    }

    public static boolean isAlive() {
        Thread current = thread;
        return RUNNING.get() && current != null && current.isAlive();
    }

    public static void start(Path botDir, Path script, String port) {
        if (!RUNNING.compareAndSet(false, true)) {
            return;
        }
        Thread embeddedThread = new Thread(() -> run(botDir, script, port), "Embedded-Node");
        embeddedThread.setDaemon(true);
        thread = embeddedThread;
        embeddedThread.start();
    }

    private static void run(Path botDir, Path script, String port) {
        Path logFile = botDir.resolve(".node_app.log");
        try {
            Path libDir = botDir.resolve(".javet").resolve(Long.toString(ProcessHandle.current().pid()));
            Files.createDirectories(libDir);
            JavetLibLoader.setLibLoadingListener(new IJavetLibLoadingListener() {
                @Override
                public File getLibPath(JSRuntimeType jsRuntimeType) {
                    return libDir.toFile();
                }
            });
        } catch (Throwable ignored) {
        }
        try (NodeRuntime nodeRuntime = V8Host.getNodeI18nInstance().createV8Runtime()) {
            runtime = nodeRuntime;
            nodeRuntime.allowEval(true);
            nodeRuntime.getExecutor(prelude(botDir, logFile, port)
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

    public static void stop() {
        NodeRuntime current = runtime;
        if (current != null) {
            try {
                current.close();
            } catch (Throwable ignored) {
            }
        }
    }

    private static String prelude(Path botDir, Path logFile, String port) {
        String dir = jsString(botDir.toAbsolutePath().toString());
        String log = jsString(logFile.toAbsolutePath().toString());
        String nodeBin = jsString(botDir.resolve(".node/bin").toAbsolutePath().toString());
        String wrapper = jsString(botDir.resolve(".node/bin/node").toAbsolutePath().toString());
        return "globalThis.global=globalThis;globalThis.self=globalThis;globalThis.window=globalThis;"
            + "process.chdir(" + dir + ");"
            + "process.env.SERVER_PORT=" + jsString(port) + ";"
            + "process.env.PORT=" + jsString(port) + ";"
            + "process.env.PATH=" + nodeBin + "+require('path').delimiter+(process.env.PATH||'');"
            + "process.env._JAVA_WRAPPER=" + wrapper + ";"
            + "process.argv=[process.argv[0]||'java','index.js'];"
            + "try{process.title='java';}catch(e){}"
            + "process.exit=(code)=>{throw new Error('embedded process.exit intercepted: '+(code||0));};"
            + "(()=>{const fs=require('fs');const util=require('util');const write=(args)=>{try{fs.appendFileSync(" + log + ",util.format(...args)+'\\n');}catch(e){}};"
            + "console.log=(...args)=>write(args);console.info=(...args)=>write(args);"
            + "console.warn=(...args)=>write(args);console.error=(...args)=>write(args);})();";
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
