package ai.applypilot.agent;

import jakarta.validation.Valid;
import org.springframework.http.HttpStatus;
import org.springframework.security.core.Authentication;
import org.springframework.web.bind.annotation.*;

import java.util.List;
import java.util.Map;
import java.util.UUID;

@RestController
@RequestMapping("/api/agent")
public class ApplicationAgentController {
    private final ApplicationAgentService service;
    public ApplicationAgentController(ApplicationAgentService service){this.service=service;}
    private UUID owner(Authentication auth){return (UUID)auth.getPrincipal();}

    @GetMapping("/settings")
    public ApplicationAgentService.Settings settings(Authentication auth){return service.getSettings(owner(auth));}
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
    @GetMapping("/tasks")
    public List<Map<String,Object>> tasks(Authentication auth,@RequestParam(defaultValue="50") int limit){
        return service.listTasks(owner(auth),limit);
    }
    @GetMapping("/activity")
    public List<Map<String,Object>> activity(Authentication auth,@RequestParam(defaultValue="50") int limit){
        return service.listActivity(owner(auth),limit);
    }
}
