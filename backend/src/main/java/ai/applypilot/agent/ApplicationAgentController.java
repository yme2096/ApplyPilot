package ai.applypilot.agent;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.Objects;
import java.util.UUID;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.web.server.ResponseStatusException;

@RestController
@RequestMapping("/api/agent")
public class ApplicationAgentController {
    private final ApplicationAgentService service;
    private final byte[] workerToken;
    public ApplicationAgentController(ApplicationAgentService service,@Value("${app.agent.fixture-execution.token:}") String workerToken){this.service=service;this.workerToken=workerToken.getBytes(StandardCharsets.UTF_8);}
    private UUID owner(Authentication auth){return (UUID)auth.getPrincipal();}

    @GetMapping("/settings")
    public ApplicationAgentService.Settings settings(Authentication auth){return service.getSettings(owner(auth));}

    @GetMapping("/runtime-status")
    public Map<String,Object> runtimeStatus(Authentication auth){return service.runtimeStatus(owner(auth));}

    @GetMapping("/bridge-state")
    public Map<String,Boolean> bridgeState(Authentication auth){return Map.of("reviewAllowed",service.bridgeAllowed(owner(auth)));}
    @GetMapping("/master-resume")
    public ResponseEntity<ApplicationAgentService.MasterResume> master(Authentication auth) {
        return service.master(owner(auth)).map(ResponseEntity::ok).orElseGet(()->ResponseEntity.noContent().build());
    }
    @PutMapping("/master-resume")
    public void selectMaster(Authentication auth,@RequestBody ApplicationAgentService.MasterResume master) {
        service.selectMaster(owner(auth),master);
    }
    @PutMapping("/settings")
    public ApplicationAgentService.Settings update(Authentication auth,@Valid @RequestBody ApplicationAgentService.SettingsRequest request){
        return service.saveSettings(owner(auth),request);
    }
    @PostMapping("/start")
    public Map<String,String> start(Authentication auth){service.startOrResume(owner(auth));return Map.of("state","RUNNING");}
    @PostMapping("/pause")
    public Map<String,String> pause(Authentication auth){service.pause(owner(auth));return Map.of("state","PAUSED");}
    @PostMapping("/resume")
    public Map<String,String> resume(Authentication auth){service.resume(owner(auth));return Map.of("state","RUNNING");}
    @PostMapping("/stop")
    public Map<String,String> stop(Authentication auth){service.stop(owner(auth));return Map.of("state","STOPPED");}
    @PostMapping("/tasks/discover") @ResponseStatus(HttpStatus.ACCEPTED)
    public Map<String,Object> discover(Authentication auth,@RequestBody(required=false) ApplicationAgentService.TaskRequest request){
        UUID id=service.queueDiscovery(owner(auth),request==null?null:request.idempotencyKey());
        return Map.of("taskId",id,"status","QUEUED");
    }
    @PostMapping("/tasks/prepare") @ResponseStatus(HttpStatus.ACCEPTED)
    public Map<String,Object> prepare(Authentication auth,@Valid @RequestBody ApplicationAgentService.TaskRequest request){
        UUID id=service.queuePreparation(owner(auth),request);
        return Map.of("taskId",id,"status","QUEUED");
    }

    @PostMapping("/tasks/process-own-preparation")
    public Map<String,Boolean> processOwnPreparation(Authentication auth) {
        return Map.of("processed",service.processOwnPreparation(owner(auth)));
    }
    @PostMapping("/tasks/execute-fixture") @ResponseStatus(HttpStatus.ACCEPTED)
    public Map<String,Object> executeFixture(Authentication auth,@RequestBody ApplicationAgentService.FixtureExecutionRequest request){
        UUID id=service.queueFixtureExecution(owner(auth),request);
        return Map.of("taskId",id,"status","QUEUED","fixtureOnly",true);
    }
    @GetMapping("/tasks")
    public List<Map<String,Object>> tasks(Authentication auth,@RequestParam(defaultValue="50") int limit){
        return service.listTasks(owner(auth),limit);
    }
    @GetMapping("/activity")
    public List<Map<String,Object>> activity(Authentication auth,@RequestParam(defaultValue="50") int limit){
        return service.listActivity(owner(auth),limit);
    }
    @GetMapping("/internal/fixture-tasks/{taskId}/active")
    public Map<String,Object> fixtureTaskActive(@PathVariable UUID taskId,@RequestHeader(name="X-Agent-Worker-Token",required=false) String supplied){
        byte[] provided=Objects.requireNonNullElse(supplied,"").getBytes(StandardCharsets.UTF_8);
        if(workerToken.length<32||provided.length!=workerToken.length||!MessageDigest.isEqual(workerToken,provided))
            throw new ResponseStatusException(HttpStatus.UNAUTHORIZED,"Worker authentication failed.");
        String state=service.fixtureTaskState(taskId);
        return Map.of("active","ACTIVE".equals(state),"state",state);
    }
}
