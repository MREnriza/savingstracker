package com.savings.tracker.web;

import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RestController;

import java.util.Map;

/**
 * Placeholder for a future two-way Google Sheets synchronisation.
 *
 * <p>Real API sync is intentionally not enabled yet (it would require Google
 * Cloud credentials that must never live in the repository). Until then the
 * frontend exports a {@code cashflow.xlsx} file that can be uploaded to Google
 * Sheets manually.
 */
@RestController
public class SheetsController {

    /**
     * Always answers 501 Not Implemented with a pointer to the manual export.
     *
     * @return error payload explaining how to sync manually
     */
    @PostMapping("/api/sheets/sync")
    public ResponseEntity<Map<String, String>> sync() {
        return ResponseEntity.status(HttpStatus.NOT_IMPLEMENTED).body(Map.of(
                "message",
                "Google Sheets sync is not enabled yet. Use Export -> cashflow.xlsx and open it in Google Sheets."
        ));
    }
}
