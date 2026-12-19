package com.savings.tracker.web;

import com.savings.tracker.service.CurrencyService;
import com.savings.tracker.service.EntryService;
import com.savings.tracker.web.dto.SummaryResponse;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

import java.math.BigDecimal;
import java.util.Map;

/**
 * Read-only endpoints for dashboard totals and currency rates.
 */
@RestController
@RequestMapping("/api")
public class SummaryController {

    private final EntryService entryService;
    private final CurrencyService currencyService;

    public SummaryController(EntryService entryService, CurrencyService currencyService) {
        this.entryService = entryService;
        this.currencyService = currencyService;
    }

    /**
     * @return income, expenses, net saved and per-category expense totals in EUR
     */
    @GetMapping("/summary")
    public SummaryResponse summary() {
        return entryService.summary();
    }

    /**
     * Returns all supported currencies as units per 1 EUR. The response shape is
     * {@code {"base":"EUR","rates":{"EUR":1,"USD":1.08,...}}}.
     *
     * @return base currency and rate table
     */
    @GetMapping("/rates")
    public Map<String, Object> rates() {
        Map<String, BigDecimal> rates = currencyService.rates();
        return Map.of("base", "EUR", "rates", rates);
    }
}
