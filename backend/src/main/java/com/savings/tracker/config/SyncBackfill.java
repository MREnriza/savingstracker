package com.savings.tracker.config;

import com.savings.tracker.domain.Entry;
import com.savings.tracker.repo.EntryRepository;
import jakarta.persistence.EntityManager;
import org.springframework.boot.ApplicationArguments;
import org.springframework.boot.ApplicationRunner;
import org.springframework.stereotype.Component;
import org.springframework.transaction.annotation.Transactional;

import java.util.List;
import java.util.UUID;

/**
 * One-time, idempotent upgrade of data created before the sync feature.
 *
 * <p>Existing rows predate the {@code sync_id} and {@code deleted} columns, so
 * they are given a fresh UUID and an explicit {@code deleted = false} at
 * startup. Entries that already carry a sync id are left untouched, making
 * this safe to run on every boot.
 */
@Component
public class SyncBackfill implements ApplicationRunner {

    private final EntityManager entityManager;
    private final EntryRepository repository;

    public SyncBackfill(EntityManager entityManager, EntryRepository repository) {
        this.entityManager = entityManager;
        this.repository = repository;
    }

    @Override
    @Transactional
    public void run(ApplicationArguments args) {
        // The column is added as nullable by ddl-auto; make the NULLs explicit
        // so the "deleted = false" queries match every pre-existing row.
        entityManager.createNativeQuery(
                "update entries set deleted = false where deleted is null").executeUpdate();

        List<Entry> rows = repository.findAll();
        for (Entry entry : rows) {
            if (entry.getSyncId() == null) {
                entry.setSyncId(UUID.randomUUID().toString());
            }
        }
    }
}
