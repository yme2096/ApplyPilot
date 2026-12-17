package ai.applypilot.identity;
import jakarta.validation.Valid; import jakarta.validation.constraints.Email; import jakarta.validation.constraints.NotBlank; import jakarta.validation.constraints.Size; import org.springframework.http.HttpStatus; import org.springframework.web.bind.annotation.*;
@RestController @RequestMapping("/api/auth") public class AuthController {
 private final AuthService service; private final PasswordResetService passwordReset; private final RegistrationService registration;
 public AuthController(AuthService service,PasswordResetService passwordReset,RegistrationService registration){this.service=service;this.passwordReset=passwordReset;this.registration=registration;}
 public record Credentials(@NotBlank @Email @Size(max=320) String email,@NotBlank @Size(min=12,max=128) String password){}
 public record Refresh(@NotBlank String refreshToken){}
 public record ResetRequest(@NotBlank @Email String email){}
 public record ResetConfirm(@NotBlank String token,@NotBlank @Size(min=12,max=128) String newPassword){}
 @org.springframework.beans.factory.annotation.Autowired(required=false)
 private RealAuthBudget authBudget;
 @PostMapping("/register") @ResponseStatus(HttpStatus.CREATED)
 public AuthService.AuthResponse register(@Valid @RequestBody Credentials c,
        @RequestHeader(value="X-ApplyPilot-Invite", required=false) String invite) {
    if (authBudget!=null) authBudget.check(c.email());
    return registration.register(c.email(),c.password(),invite);
 }
 @PostMapping("/login") public AuthService.AuthResponse login(@Valid @RequestBody Credentials c){if(authBudget!=null)authBudget.check(c.email());return service.login(c.email(),c.password());}
 @PostMapping("/refresh") public AuthService.AuthResponse refresh(@Valid @RequestBody Refresh r){return service.rotate(r.refreshToken());}
 @PostMapping("/logout") @ResponseStatus(HttpStatus.NO_CONTENT) public void logout(@Valid @RequestBody Refresh r){service.logout(r.refreshToken());}
 @PostMapping("/password-reset/request") @ResponseStatus(HttpStatus.ACCEPTED) public void requestReset(@Valid @RequestBody ResetRequest r){if(authBudget!=null)authBudget.check(r.email());passwordReset.request(r.email());}
 @PostMapping("/password-reset/confirm") @ResponseStatus(HttpStatus.NO_CONTENT) public void confirmReset(@Valid @RequestBody ResetConfirm r){passwordReset.confirm(r.token(),r.newPassword());}
}
