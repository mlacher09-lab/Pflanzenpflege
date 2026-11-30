# Hinweise für Claude

- Token sparen: Für Teilaufgaben, bei denen es sinnvoll ist (Suchen im Code, Recherche, mechanische Änderungen, Tests ausführen und auswerten), Agents mit schwächeren/günstigeren Modellen (z. B. `haiku` oder `sonnet`) einsetzen statt alles mit dem Hauptmodell zu erledigen.
- Tests: `npm run dev` starten, dann `npm test` (Playwright-E2E). Ohne `/api`-Backend schlagen lokal 3 API-Prüfungen erwartungsgemäß fehl.
