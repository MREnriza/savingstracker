package com.savings.tracker.domain;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.GeneratedValue;
import jakarta.persistence.GenerationType;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;

import java.math.BigDecimal;
import java.time.Instant;
import java.time.LocalDate;
import java.util.UUID;

/**
 * A single income or expense record.
 *
 * <p>Amounts may be entered in any supported currency. Each entry stores both
 * the original {@link #amount} with its {@link #currency} and
 * {@link #exchangeRate}, and the converted {@link #amountEur} that is used for
 * every total and chart. Expenses always have a category; income does not.
 * The mapped table is {@code entries}. Composite indexes matching the
 * newest-first listing order {@code (entry_date, created_at, id)} and its
 * type-filtered variant {@code (type, entry_date, created_at, id)} let the
 * database satisfy the ordered limit query without a separate sort.
 */
@Entity
@Table(name = "entries", indexes = {
        @Index(name = "idx_entries_date_order", columnList = "entry_date, created_at, id"),
        @Index(name = "idx_entries_type_date_order", columnList = "type, entry_date, created_at, id")
})
public class Entry {

    /** Auto-generated primary key; {@code null} until first persisted. */
    @Id
    @GeneratedValue(strategy = GenerationType.IDENTITY)
    private Long id;

    /**
     * Stable identifier shared across devices by the sync protocol. Unlike
     * {@link #id} (local auto-increment), it is generated once per entry and
     * never changes, so the APK and the server can recognise the same entry.
     */
    @Column(name = "sync_id", length = 36, unique = true)
    private String syncId;

    /**
     * Tombstone flag for sync: deleted entries are kept (hidden from every
     * list, total and export) so the deletion can propagate to other devices.
     * {@code Boolean} rather than {@code boolean} so rows created before the
     * sync feature (NULL column) read as "not deleted".
     */
    @Column(name = "deleted")
    private Boolean deleted = Boolean.FALSE;

    /** Calendar day the entry belongs to (first of the month for cashflow imports). */
    @Column(name = "entry_date", nullable = false)
    private LocalDate date;

    /** Whether this entry adds to or subtracts from savings. */
    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 16)
    private EntryType type;

    /** Expense category; {@code null} for income entries. */
    @Enumerated(EnumType.STRING)
    @Column(length = 16)
    private ExpenseCategory category;

    /** Positive amount expressed in {@link #currency}. */
    @Column(nullable = false, precision = 19, scale = 4)
    private BigDecimal amount;

    /** ISO-4217 code of the currency the amount was entered in. */
    @Column(nullable = false, length = 3)
    private String currency = "EUR";

    /** Units of {@link #currency} per 1 EUR at the time the entry was recorded. */
    @Column(nullable = false, precision = 19, scale = 8)
    private BigDecimal exchangeRate = BigDecimal.ONE;

    /** EUR equivalent of {@link #amount}, rounded to four decimals. */
    @Column(nullable = false, precision = 19, scale = 4)
    private BigDecimal amountEur;

    /** Optional free-text remark. */
    @Column(length = 255)
    private String note;

    /** Creation timestamp, set once on insert. */
    @Column(nullable = false, updatable = false)
    private Instant createdAt;

    /** Last modification timestamp, refreshed on every update. */
    @Column(nullable = false)
    private Instant updatedAt;

    /**
     * Fills the fields every new entry needs before it is first inserted:
     * a sync identifier and the timestamps. Values already set (for example by
     * a sync import, which must preserve the originating device's timestamps)
     * are left untouched.
     */
    @PrePersist
    void onCreate() {
        if (syncId == null) {
            syncId = UUID.randomUUID().toString();
        }
        if (createdAt == null) {
            createdAt = Instant.now();
        }
        if (updatedAt == null) {
            updatedAt = createdAt;
        }
    }

    /** Marks the entry as modified now; called by every service that edits it. */
    public void touch() {
        updatedAt = Instant.now();
    }

    public Long getId() {
        return id;
    }

    public void setId(Long id) {
        this.id = id;
    }

    public String getSyncId() {
        return syncId;
    }

    public void setSyncId(String syncId) {
        this.syncId = syncId;
    }

    /** True when this row is a sync tombstone; hidden from lists, totals and exports. */
    public boolean isDeleted() {
        return Boolean.TRUE.equals(deleted);
    }

    public void setDeleted(boolean deleted) {
        this.deleted = deleted;
    }

    public LocalDate getDate() {
        return date;
    }

    public void setDate(LocalDate date) {
        this.date = date;
    }

    public EntryType getType() {
        return type;
    }

    public void setType(EntryType type) {
        this.type = type;
    }

    public ExpenseCategory getCategory() {
        return category;
    }

    public void setCategory(ExpenseCategory category) {
        this.category = category;
    }

    public BigDecimal getAmount() {
        return amount;
    }

    public void setAmount(BigDecimal amount) {
        this.amount = amount;
    }

    public String getCurrency() {
        return currency;
    }

    public void setCurrency(String currency) {
        this.currency = currency;
    }

    public BigDecimal getExchangeRate() {
        return exchangeRate;
    }

    public void setExchangeRate(BigDecimal exchangeRate) {
        this.exchangeRate = exchangeRate;
    }

    public BigDecimal getAmountEur() {
        return amountEur;
    }

    public void setAmountEur(BigDecimal amountEur) {
        this.amountEur = amountEur;
    }

    public String getNote() {
        return note;
    }

    public void setNote(String note) {
        this.note = note;
    }

    public Instant getCreatedAt() {
        return createdAt;
    }

    public void setCreatedAt(Instant createdAt) {
        this.createdAt = createdAt;
    }

    public Instant getUpdatedAt() {
        return updatedAt;
    }

    public void setUpdatedAt(Instant updatedAt) {
        this.updatedAt = updatedAt;
    }
}
