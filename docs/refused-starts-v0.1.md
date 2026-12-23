# Geweigerde starts v0.1

Een start die EAIwork weigert, verandert niets aan de toestand. Daarom staat hij niet in `worker-events.jsonl`. Zonder apart spoor is later niet te zien of een start geweigerd is of nooit gevraagd.

`refused-starts.jsonl` staat in dezelfde map als het operationslog. Elke regel heeft dezelfde vorm (`seq`, `prev`, `hash`, `payload`) en bevat:

- `event.type`: altijd `start.refused`;
- `event.attempted`: `task.started`, `task.lease.claim` of `mission.automation.start`;
- `event.missionId`, `event.taskId` en `event.reason`;
- `actor`: wie of wat de start vroeg;
- `after`: nummer en hash van de laatste geaccepteerde logregel, zodat de volgorde zichtbaar blijft.

Er staat geen plan, invoer of uitvoer van een worker in.

## Grenzen

- Alleen starts. Andere geweigerde gebeurtenissen worden niet vastgelegd.
- Een uitvoerder die om werk vraagt en niets krijgt, heeft geen start gevraagd. Dat staat hier dus niet in.
- Na 10.000 regels stopt het spoor. `/ops/verify` meldt dan `full: true`.
- Is het bestand beschadigd of buiten EAIwork gewijzigd, dan schrijft EAIwork er niet meer in en meldt `/ops/verify` de reden. Het operationslog blijft bruikbaar.
- De keten laat een gewijzigde regel zien, maar niet dat de laatste regels zijn afgeknipt. Er is geen aparte getuige.
