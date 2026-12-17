package ai.applypilot.agent;

import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.ObjectProvider;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.data.redis.core.StringRedisTemplate;
import org.springframework.stereotype.Component;

import java.util.Locale;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.LongSupplier;
import java.util.function.Supplier;

/** Fail-closed host-resource gate and deterministic daytime/overnight task pacing. */
@Component
public class AgentResourceBudget {
    public static final String RESOURCE_KEY = "applypilot:agent:host-resource";
    public static final String MODE_KEY = "applypilot:agent:runtime-mode";
    private final Supplier<String> resourceReader;
    private final Supplier<String> modeReader;
    private final String configuredMode;
    private final long daytimeIntervalNanos;
    private final long overnightIntervalNanos;
    private final LongSupplier nanoTime;
    private final AtomicLong lastTaskStarted = new AtomicLong(Long.MIN_VALUE);

    @Autowired
    public AgentResourceBudget(ObjectProvider<StringRedisTemplate> redisProvider,
            @Value("${app.agent.runtime.mode:DAYTIME}") String configuredMode,
            @Value("${app.agent.daytime-task-interval-ms:60000}") long daytimeIntervalMs,
            @Value("${app.agent.overnight-task-interval-ms:5000}") long overnightIntervalMs,
            @Value("${app.cardless:false}") boolean cardless) {
        this(cardless ? AgentResourceBudget::containerMemory : () -> readRedis(redisProvider,RESOURCE_KEY),
                cardless ? () -> null : () -> readRedis(redisProvider,MODE_KEY),
                configuredMode, daytimeIntervalMs, overnightIntervalMs, System::nanoTime);
    }

    /** A cloud job shares a small cgroup with the parser. Unknown capacity means no background work. */
    static String containerMemory() {
        Runtime heap = Runtime.getRuntime();
        long headroom = heap.maxMemory() - heap.totalMemory() + heap.freeMemory();
        if (headroom < (48L << 20)) return null;
        try {
            var base = java.nio.file.Path.of("/sys/fs/cgroup");
            boolean v2 = java.nio.file.Files.exists(base.resolve("memory.max"));
            var limitFile = base.resolve(v2 ? "memory.max" : "memory/memory.limit_in_bytes");
            if (java.nio.file.Files.exists(limitFile)) {
                long limit = Long.parseLong(java.nio.file.Files.readString(limitFile).trim());
                long used = Long.parseLong(java.nio.file.Files.readString(base.resolve(v2 ? "memory.current" : "memory/memory.usage_in_bytes")).trim());
                return used > 0 && limit - used >= (96L << 20) ? "NORMAL" : null;
            }
            // Development smoke tests on Windows must retain the laptop reserve.
            if (System.getProperty("os.name").startsWith("Windows") &&
                    java.lang.management.ManagementFactory.getOperatingSystemMXBean() instanceof com.sun.management.OperatingSystemMXBean os
                    && os.getFreeMemorySize() >= (2304L << 20)) return "NORMAL";
        } catch (Exception unavailable) { return null; }
        return null;
    }

    AgentResourceBudget(Supplier<String> resourceReader, Supplier<String> modeReader, String configuredMode,
            long daytimeIntervalMs, long overnightIntervalMs, LongSupplier nanoTime) {
        this.resourceReader=resourceReader; this.modeReader=modeReader;
        this.configuredMode=normalizeMode(configuredMode);
        this.daytimeIntervalNanos=Math.max(0,daytimeIntervalMs)*1_000_000L;
        this.overnightIntervalNanos=Math.max(0,overnightIntervalMs)*1_000_000L;
        this.nanoTime=nanoTime;
    }

    public boolean resourcesNormal() { return "NORMAL".equals(read(resourceReader)); }
    public String mode() {
        String dynamic=read(modeReader);
        return dynamic==null?configuredMode:normalizeMode(dynamic);
    }
    public boolean canScheduleDiscovery() { return resourcesNormal() && "OVERNIGHT".equals(mode()); }
    public boolean canStartBackgroundTask() {
        if (!resourcesNormal()) return false;
        long last=lastTaskStarted.get();
        if (last==Long.MIN_VALUE) return true;
        long interval="OVERNIGHT".equals(mode())?overnightIntervalNanos:daytimeIntervalNanos;
        return nanoTime.getAsLong()-last>=interval;
    }
    public void markTaskStarted() { lastTaskStarted.set(nanoTime.getAsLong()); }

    private static String read(Supplier<String> source) {
        try { String value=source.get(); return value==null?null:value.trim().toUpperCase(Locale.ROOT); }
        catch (RuntimeException unavailable) { return null; }
    }
    private static String readRedis(ObjectProvider<StringRedisTemplate> provider,String key) {
        StringRedisTemplate redis=provider.getIfAvailable();
        return redis==null?null:redis.opsForValue().get(key);
    }
    private static String normalizeMode(String mode) { return "OVERNIGHT".equalsIgnoreCase(mode)?"OVERNIGHT":"DAYTIME"; }
}
