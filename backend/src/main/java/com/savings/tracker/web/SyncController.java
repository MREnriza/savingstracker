package com.savings.tracker.web;

import com.savings.tracker.service.SyncService;
import com.savings.tracker.web.dto.SyncRequest;
import com.savings.tracker.web.dto.SyncResponse;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.LinkedHashMap;
import java.util.Map;

/**
 * Two-way sync endpoint used by the Android app to exchange its on-device
 * database with the desktop backend (see {@link SyncService}).
 *
 * <p>When the {@code SYNC_TOKEN} environment variable is configured (strongly
 * recommended before exposing the backend through a tunnel), every request
 * must carry the same value in the {@code X-Sync-Token} header.
 */
@RestController
@RequestMapping("/api/sync")
public class SyncController {

    private final SyncService syncService;
    private final String token;

    public SyncController(SyncService syncService, @Value("${app.sync.token:}") String token) {
        this.syncService = syncService;
        this.token = token == null ? "" : token.trim();
    }

    /**
     * Merges the phone dataset into the server and returns the merged state.
     *
     * @param request  client entries (tombstones included) and optional mode
     * @param provided value of the {@code X-Sync-Token} header, when sent
     * @return the full server dataset, or 401 when the token does not match
     */
    @PostMapping
    public ResponseEntity<Object> sync(
            @RequestBody(required = false) SyncRequest request,
            @RequestHeader(value = "X-Sync-Token", required = false) String provided) {
        if (!authorized(provided)) {
            Map<String, Object> error = new LinkedHashMap<>();
            error.put("status", HttpStatus.UNAUTHORIZED.value());
            error.put("message", "Invalid sync token");
            return ResponseEntity.status(HttpStatus.UNAUTHORIZED).body(error);
        }
        SyncResponse response = syncService.sync(request);
        return ResponseEntity.ok(response);
    }

    /** Constant-time token comparison; an unset token disables the check (local use). */
    private boolean authorized(String provided) {
        if (token.isBlank()) {
            return true;
        }
        byte[] expected = token.getBytes(StandardCharsets.UTF_8);
        byte[] actual = (provided == null ? "" : provided).getBytes(StandardCharsets.UTF_8);
        return MessageDigest.isEqual(expected, actual);
    }
}
