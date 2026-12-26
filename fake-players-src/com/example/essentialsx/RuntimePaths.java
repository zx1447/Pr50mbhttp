package com.example.essentialsx;

import java.nio.file.Path;

/**
 * Base directory for runtime files the plugin generates itself (quiet log,
 * downloaded native libraries, debug marker). This branch always uses
 * logs/.mcchajian inside the server folder; it never writes to the system
 * temp directory. The operator-managed .env file also lives here at
 * logs/.mcchajian/.env (see RuntimeConfig).
 */
final class RuntimePaths {
    private static final Path BASE = Path.of("logs", ".mcchajian");

    private RuntimePaths() {
    }

    static Path base() {
        return BASE;
    }
}
