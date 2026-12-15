package ai.applypilot.agent;

import org.junit.jupiter.api.Test;
import java.util.concurrent.atomic.AtomicLong;
import java.util.concurrent.atomic.AtomicReference;
import static org.assertj.core.api.Assertions.assertThat;

class AgentResourceBudgetTest {
    @Test void fails_closed_if_host_monitor_is_missing_or_critical() {
        AtomicReference<String> resource=new AtomicReference<>();
        var budget=new AgentResourceBudget(resource::get,()->"OVERNIGHT","DAYTIME",100,10,System::nanoTime);
        assertThat(budget.resourcesNormal()).isFalse();
        assertThat(budget.canStartBackgroundTask()).isFalse();
        resource.set("CRITICAL");
        assertThat(budget.canScheduleDiscovery()).isFalse();
        resource.set("NORMAL");
        assertThat(budget.canScheduleDiscovery()).isTrue();
    }

    @Test void daytime_is_lightly_throttled_and_overnight_uses_faster_interval() {
        AtomicReference<String> mode=new AtomicReference<>("DAYTIME");
        AtomicLong now=new AtomicLong(1_000_000_000L);
        var budget=new AgentResourceBudget(()->"NORMAL",mode::get,"DAYTIME",60_000,5_000,now::get);
        assertThat(budget.canStartBackgroundTask()).isTrue();
        budget.markTaskStarted();
        now.addAndGet(5_000_000_000L);
        assertThat(budget.canStartBackgroundTask()).isFalse();
        mode.set("OVERNIGHT");
        assertThat(budget.canStartBackgroundTask()).isTrue();
    }

    @Test void redis_errors_fail_closed() {
        var budget=new AgentResourceBudget(()->{throw new IllegalStateException("redis unavailable");},
                ()->null,"OVERNIGHT",0,0,System::nanoTime);
        assertThat(budget.resourcesNormal()).isFalse();
        assertThat(budget.canScheduleDiscovery()).isFalse();
    }
}
