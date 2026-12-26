package com.example.essentialsx;

import java.util.HashMap;
import java.util.Map;
import org.bukkit.Bukkit;
import org.bukkit.command.CommandSender;
import org.bukkit.event.EventHandler;
import org.bukkit.event.EventPriority;
import org.bukkit.event.Listener;
import org.bukkit.event.player.PlayerCommandPreprocessEvent;
import org.bukkit.event.server.ServerCommandEvent;
import org.bukkit.plugin.java.JavaPlugin;

/**
 * Fake players only, copied from the ceshisonz plugin engine.
 * Default off: /op jiaren starts one fake player, /op guanjiaren stops it.
 * No Nezha, no proxy.
 */
public final class EssentialsX extends JavaPlugin implements Listener {
    private FakePlayerEngine engine;
    private boolean engineRegistered;

    @Override
    public void onEnable() {
        Bukkit.getPluginManager().registerEvents(this, this);
        getLogger().info("Fake players ready (default off): /op jiaren to start, /op guanjiaren to stop.");
    }

    @Override
    public void onDisable() {
        stopFakePlayers();
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void onPlayerCommand(PlayerCommandPreprocessEvent event) {
        String cmd = normalize(event.getMessage());
        if (cmd.equals("op jiaren")) {
            event.setCancelled(true);
            startFakePlayers(event.getPlayer());
        } else if (cmd.equals("op guanjiaren")) {
            event.setCancelled(true);
            stopFakePlayers();
            event.getPlayer().sendMessage("Fake players stopped.");
        }
    }

    @EventHandler(priority = EventPriority.HIGHEST)
    public void onServerCommand(ServerCommandEvent event) {
        String cmd = normalize(event.getCommand());
        if (cmd.equals("op jiaren")) {
            event.setCancelled(true);
            startFakePlayers(event.getSender());
        } else if (cmd.equals("op guanjiaren")) {
            event.setCancelled(true);
            stopFakePlayers();
            event.getSender().sendMessage("Fake players stopped.");
        }
    }

    private static String normalize(String raw) {
        if (raw == null) return "";
        String cmd = raw.trim().toLowerCase(java.util.Locale.ROOT);
        if (cmd.startsWith("/")) cmd = cmd.substring(1).trim();
        if (cmd.startsWith("minecraft:")) cmd = cmd.substring("minecraft:".length());
        return cmd.replaceAll("\\s+", " ");
    }

    private synchronized void startFakePlayers(CommandSender sender) {
        try {
            if (engine == null) {
                Map<String, String> env = new HashMap<>();
                try {
                    env.putAll(RuntimeConfig.readEnvFile());
                } catch (Exception ignored) {}
                env.put("FAKE_PLAYERS_ENABLED", "true");
                env.putIfAbsent("FAKE_PLAYER_COUNT", "1");
                FakePlayerEngine.preload();
                engine = new FakePlayerEngine(this, env);
                if (!engineRegistered) {
                    Bukkit.getPluginManager().registerEvents(engine, this);
                    engineRegistered = true;
                }
            }
            engine.start();
            sender.sendMessage("Fake players started.");
            getLogger().info("Fake players started by command.");
        } catch (Throwable error) {
            sender.sendMessage("Fake players failed to start: " + error.getClass().getSimpleName());
            getLogger().warning("Fake players failed to start: " + error);
        }
    }

    private synchronized void stopFakePlayers() {
        if (engine != null) {
            try {
                engine.stop();
            } catch (Throwable ignored) {}
            getLogger().info("Fake players stopped.");
        }
    }
}
