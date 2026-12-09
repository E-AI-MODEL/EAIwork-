# Besloten release-overzicht voor EAI Lescheck

Het publieke Lescheck op eaimodel.nl en het eigenaarsdashboard zijn twee aparte routes. De publieke site heeft geen toegang tot EAIwork-gegevens. In EAIwork toont `/owner` na aanmelding de status van één door de beheerder gekozen pull request. Er staat geen demo-uitkomst als echt resultaat in dit overzicht.

## Lokaal inschakelen

Voer dit uit op de besloten EAIwork-server, **niet** vanuit het publieke websitepakket. Gebruik de bestaande serverconfiguratie voor `EAI_DIR`, `EAI_TOKENS`, de sleutelbestanden en de witness-map. Activeer het overzicht met `EAI_OWNER_RELEASE=/pad/buiten-de-site/owner-release.json`. Voor een opdracht uit het journal stel je ook `EAI_OPERATIONS_DIR` in.

Voorbeeld van het formaat; het PR-nummer en de actor-ID hieronder zijn voorbeelden:

```json
{
  "ownerActorId": "person:lescheck-owner",
  "repository": "E-AI-MODEL/website",
  "pullRequest": 123,
  "deployEnvironment": "theory7-prod",
  "budget": { "maxModelCalls": 3, "maxExtraCents": 0 }
}
```

1. Vul het echte PR-nummer en de ID van de persoon met auditrecht in. Zet voor deze persoon een willekeurige toegangssleutel in het bestaande tokenbestand, buiten de websitebuild. Een ander persoonstoken met auditrecht geeft geen toegang tot het overzicht.
2. Start `npm run serve` en open `http://127.0.0.1:8787/owner`. De pagina onthoudt de sleutel niet na sluiten of herladen. Verstuur een sleutel nooit als URL-parameter.
3. Gebruik zo nodig `EAI_GITHUB_READ_TOKEN` aan de serverkant voor leesrechten op de gekozen repository, waaronder pull requests, Actions en deployments. Dit is geen schrijftoegang. De sleutel gaat niet naar de browser of naar eaimodel.nl.
4. Met `missionId` kan het dashboard één bestaande opdracht uit het gecontroleerde EAIwork-journal tonen. De opdracht moet van dezelfde eigenaar zijn. Een andere opdracht kan niet via een URL-parameter worden opgezocht.
5. Voeg na werkelijk verricht werk desgewenst `receipts` toe: per vermelding `role` (`Dot`, `ChatGPT/Codex`, `Claude` of `Browsermodel`), `commitSha`, `detail` en `sourceUrl`. Neem alleen bronverwijzingen op die in deze besloten omgeving mogen staan. Het scherm labelt dit als door de eigenaar vastgelegd, niet als onafhankelijk geverifieerd. Een vermelding bij een andere commit blijft herkenbaar.

## Wat de status betekent

- **Review:** GitHub-reviews worden getoond met de informatie of ze bij de huidige PR-commit horen. Een review van een oudere versie geeft die nieuwe versie geen groen licht.
- **Tests:** workflowruns horen exact bij de PR-head die GitHub heeft gemeld. Het scherm geeft geen garantie dat elke vereiste controle aanwezig is.
- **Merge en publicatie:** een merge staat pas vast als GitHub die meldt. Voor Theory7 leest het scherm de meest recente status van een GitHub-deployment met exact de mergecommit en `theory7-prod`. Een geslaagde workflow met overgeslagen publicatie is geen geslaagde deployment. Zie [de publicatieworkflow van de website](https://github.com/E-AI-MODEL/website/blob/main/scripts/release_deployment.py).
- **Live controle:** voeg na vaststelling van het gepubliceerde bestand `live` toe met `url` op eaimodel.nl, `commitSha` gelijk aan de mergecommit en de verwachte `sha256` uit het vastgelegde release-artifact. Alleen na een geslaagde deployment wordt de actuele inhoud opgehaald en met dat ingestelde bestand vergeleken. Dit zegt niets over andere pagina's of functies. Een service die geen deployment voor deze exacte commit vastlegt, bijvoorbeeld omdat de websitepipeline een identieke bronboom oversloeg, blijft hier ongeverifieerd.
- **Budget:** dit scherm toont desgewenst de afgesproken bovengrens, niet een verzonnen verbruik. Werkelijk kosten meten en voorkomen dat een nieuwe beurt het budget overschrijdt hoort bij de uitvoerroute; die valt niet onder dit leesoverzicht.

De route gebruikt alleen leesverzoeken. Ze schrijft niet naar GitHub of het EAIwork-journal en voert geen review, merge, publicatie of rollback uit. De bouw- en releasebesluiten blijven bij Dot en de eigenaar, op basis van hun eigen vastgelegde toestemming.

## Besloten toegang op het domein

De code levert een werkende serverroute in EAIwork, nog geen gehost eigenaarsdashboard. Maak voor gecombineerde hosting een eigenaarspad of subdomein met TLS op een besloten host of achter een geauthenticeerde reverse proxy. Stuur **alleen** het overeengekomen pad naar EAIwork door; maak de algemene EAIwork- of uitvoerder-API niet publiek. Het openbare Lescheck blijft een statische site met lokale inferentie en bevat geen beheerderssleutels, dossierdata of afhankelijkheid van dit dashboard. De bestaande [HTML-galerijbeheerder](https://github.com/E-AI-MODEL/website/tree/main/services/html-galerij) laat zien hoe een afzonderlijk eigenaarspad past bij de publieke site; een galerijsessie is geen EAIwork-sessie zolang daar geen aparte, gecontroleerde koppeling voor is gebouwd.

Controleer vóór een gehoste ingebruikname: geldige eigenaarssessie, anonieme en andere ingelogde bezoekers zonder toegang, geen eigenaarspayload in de websitebuild, en één echte Lescheck-release met GitHub-reviews, tests, merge, deploymentstatus en live bestand.
