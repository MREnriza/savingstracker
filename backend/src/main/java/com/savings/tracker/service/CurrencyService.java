package com.savings.tracker.service;

import org.springframework.core.ParameterizedTypeReference;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.web.client.RestClient;

import java.math.BigDecimal;
import java.math.RoundingMode;
import java.net.http.HttpClient;
import java.time.Duration;
import java.time.Instant;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

/**
 * Converts between currencies using ECB reference rates (via the free Frankfurter API),
 * cached for a few hours. A broad static table keeps every supported currency available
 * even when offline or when the online source does not quote it.
 */
@Service
public class CurrencyService {

    /** How long a successful online refresh of the rates is kept. */
    private static final Duration TTL = Duration.ofHours(6);
    /** How long to wait before retrying after a failed online refresh. */
    private static final Duration RETRY = Duration.ofMinutes(15);

    /** Fallback rates: units of the currency per 1 EUR (approximate, refreshed online when possible). */
    private static final Map<String, BigDecimal> KNOWN_RATES;

    static {
        Map<String, BigDecimal> m = new HashMap<>();
        m.put("EUR", BigDecimal.ONE);
        m.put("USD", new BigDecimal("1.08"));
        m.put("GBP", new BigDecimal("0.85"));
        m.put("CHF", new BigDecimal("0.94"));
        m.put("JPY", new BigDecimal("162.00"));
        m.put("CAD", new BigDecimal("1.47"));
        m.put("AUD", new BigDecimal("1.64"));
        m.put("NZD", new BigDecimal("1.78"));
        m.put("CNY", new BigDecimal("7.80"));
        m.put("HKD", new BigDecimal("8.42"));
        m.put("SGD", new BigDecimal("1.45"));
        m.put("KRW", new BigDecimal("1450"));
        m.put("INR", new BigDecimal("90.20"));
        m.put("IDR", new BigDecimal("17000"));
        m.put("MYR", new BigDecimal("4.80"));
        m.put("PHP", new BigDecimal("60.00"));
        m.put("THB", new BigDecimal("37.00"));
        m.put("VND", new BigDecimal("27000"));
        m.put("QAR", new BigDecimal("3.93"));
        m.put("SAR", new BigDecimal("4.05"));
        m.put("AED", new BigDecimal("3.97"));
        m.put("ILS", new BigDecimal("4.00"));
        m.put("TRY", new BigDecimal("37.10"));
        m.put("PLN", new BigDecimal("4.30"));
        m.put("SEK", new BigDecimal("11.30"));
        m.put("NOK", new BigDecimal("11.70"));
        m.put("DKK", new BigDecimal("7.46"));
        m.put("CZK", new BigDecimal("25.20"));
        m.put("HUF", new BigDecimal("400"));
        m.put("RON", new BigDecimal("4.97"));
        m.put("BGN", new BigDecimal("1.96"));
        m.put("ISK", new BigDecimal("150"));
        m.put("BRL", new BigDecimal("5.50"));
        m.put("MXN", new BigDecimal("18.50"));
        m.put("ZAR", new BigDecimal("20.00"));
        m.put("EGP", new BigDecimal("50.00"));
        m.put("NGN", new BigDecimal("1600"));
        m.put("PKR", new BigDecimal("300"));
        m.put("BDT", new BigDecimal("120"));
        m.put("TWD", new BigDecimal("34.00"));
        m.put("KZT", new BigDecimal("480"));
        m.put("UAH", new BigDecimal("42.00"));
        KNOWN_RATES = Map.copyOf(m);
    }

    private final RestClient http = RestClient.builder()
            .baseUrl("https://api.frankfurter.dev")
            .requestFactory(requestFactory())
            .build();

    private static JdkClientHttpRequestFactory requestFactory() {
        HttpClient client = HttpClient.newBuilder()
                .connectTimeout(Duration.ofSeconds(5))
                .build();
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(client);
        factory.setReadTimeout(Duration.ofSeconds(10));
        return factory;
    }

    private volatile Map<String, BigDecimal> rates = KNOWN_RATES;
    private volatile Instant nextAttempt = Instant.EPOCH;

    /**
     * Returns the cached EUR-based rate table, refreshing it online when the
     * cache has expired.
     *
     * <p>Uses double-checked locking: the common case (cache still valid) is a
     * plain volatile read with no lock, so concurrent requests and bulk imports
     * never serialise on the network refresh. Only one thread performs a
     * refresh at a time; others wait for its result.
     *
     * @return unmodifiable map of currency code to units per 1 EUR, always including EUR
     */
    public Map<String, BigDecimal> rates() {
        if (Instant.now().isBefore(nextAttempt)) {
            return rates;
        }
        synchronized (this) {
            if (!Instant.now().isBefore(nextAttempt)) {
                refresh();
            }
            return rates;
        }
    }

    /**
     * Fetches the latest ECB rates from Frankfurter and overlays them on the
     * built-in table. On any network or parsing error the static table stays in
     * place and the next retry is scheduled after {@link #RETRY}.
     */
    private void refresh() {
        try {
            Map<String, Object> body = http.get()
                    .uri("/v1/latest?from=EUR")
                    .retrieve()
                    .body(new ParameterizedTypeReference<Map<String, Object>>() {
                    });
            Map<String, BigDecimal> parsed = new HashMap<>(KNOWN_RATES);
            parsed.put("EUR", BigDecimal.ONE);
            if (body != null && body.get("rates") instanceof Map<?, ?> raw) {
                raw.forEach((k, v) -> parsed.put(String.valueOf(k), new BigDecimal(String.valueOf(v))));
            }
            rates = Map.copyOf(parsed);
            nextAttempt = Instant.now().plus(TTL);
        } catch (Exception ex) {
            // keep the static table, retry later
            nextAttempt = Instant.now().plus(RETRY);
        }
    }

    /**
     * Looks up the units-per-EUR rate for a currency code (case-insensitive).
     *
     * @param currency ISO-4217 code; {@code null} or blank means EUR
     * @return units of the currency per 1 EUR
     * @throws IllegalArgumentException if the currency is not supported
     */
    public BigDecimal rateFor(String currency) {
        String code = currency == null ? "EUR" : currency.trim().toUpperCase(Locale.ROOT);
        BigDecimal rate = rates().get(code);
        if (rate == null) {
            throw new IllegalArgumentException("Unsupported currency: " + code);
        }
        return rate;
    }

    /**
     * Converts an amount in a foreign currency to EUR given its units-per-EUR rate.
     *
     * @param amount amount in the foreign currency
     * @param rate   units of that currency per 1 EUR
     * @return EUR value rounded to four decimals (the amount itself if the rate is missing)
     */
    public BigDecimal toEur(BigDecimal amount, BigDecimal rate) {
        if (rate == null || rate.signum() == 0) {
            return amount.setScale(4, RoundingMode.HALF_UP);
        }
        return amount.divide(rate, 4, RoundingMode.HALF_UP);
    }
}
