package com.savings.tracker.web;

import com.savings.tracker.domain.EntryType;
import com.savings.tracker.service.EntryService;
import com.savings.tracker.web.dto.EntryRequest;
import com.savings.tracker.web.dto.EntryResponse;
import jakarta.validation.Valid;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.time.LocalDate;
import java.util.List;

/**
 * CRUD endpoints for income and expense entries under {@code /api/entries}.
 */
@RestController
@RequestMapping("/api/entries")
public class EntryController {

    private final EntryService service;

    public EntryController(EntryService service) {
        this.service = service;
    }

    /**
     * Lists entries, newest first. Filtering, ordering and the row limit are
     * executed by the database.
     *
     * @param type  optional filter for income or expenses
     * @param from  optional inclusive lower date bound (ISO {@code yyyy-MM-dd})
     * @param to    optional inclusive upper date bound (ISO {@code yyyy-MM-dd})
     * @param limit maximum number of entries to return (1–1000, default 100)
     * @return matching entries
     */
    @GetMapping
    public List<EntryResponse> list(
            @RequestParam(required = false) EntryType type,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
            @RequestParam(required = false) @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
            @RequestParam(defaultValue = "100") int limit) {
        return service.list(type, from, to, limit);
    }

    /**
     * Creates a new entry; foreign amounts are converted to EUR automatically.
     *
     * @param request validated payload
     * @return the created entry with HTTP 201
     */
    @PostMapping
    public ResponseEntity<EntryResponse> create(@Valid @RequestBody EntryRequest request) {
        return ResponseEntity.status(HttpStatus.CREATED).body(service.create(request));
    }

    /**
     * Replaces an existing entry. Totals are recalculated from the new amount.
     *
     * @param id      identifier of the entry
     * @param request validated payload
     * @return the updated entry
     */
    @PutMapping("/{id}")
    public EntryResponse update(@PathVariable Long id, @Valid @RequestBody EntryRequest request) {
        return service.update(id, request);
    }

    /**
     * Deletes an entry.
     *
     * @param id identifier of the entry
     * @return HTTP 204 on success
     */
    @DeleteMapping("/{id}")
    public ResponseEntity<Void> delete(@PathVariable Long id) {
        service.delete(id);
        return ResponseEntity.noContent().build();
    }
}
