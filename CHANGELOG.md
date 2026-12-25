# Wijzigingen

## Nog niet uitgebracht

- **De fabriek meldt het zelf als ze stilstaat.** Na drie mislukte rondes op rij, of vier uur zonder ronde, komt er één issue met de vermoedelijke plek van de fout. Zie voorstel 0008.
- **De fabriek bouwt weer.** Een test gebruikte een vaste datum als "nu". Toen die voorbij was, faalde vanaf 25 december 03:47 UTC elke ronde voor de bouw begon. Een tweede vaste datum, 1 januari 2027, is ook weg.
- **`repo-review` start ook na rondes op een andere branch.** Die gebruiken dezelfde nummering, waardoor op `main` een gat ontstond en de eerste start werd geweigerd.
- **Duidelijkere opdracht voor `goal-reviewer`.** Met één regel per uitvoerveld slaagden 2 van 5 gemeten bouwen; met de oude tekst geen enkele van 15. De voorbeelden en de poort zijn gelijk gebleven.
- **Ollama staat overal vast.** Drie metingen haalden een los installatiescript van internet; nu gebruiken ze dezelfde gecontroleerde versie als de rest. Een test bewaakt dat.
- **Het overzicht van openstaande PR's werkt weer.** Een actie verwees naar de commit van een andere actie. Een test controleert nu alle vaste verwijzingen in de workflows.
- **Geen sleutels meer om in te stellen.** `repo-review` maakt per ronde een eigen sleutelpaar en start zelf op. Een test houdt tegen dat een workflow weer op een bewaarde sleutel wacht. Zie voorstel 0007.
- **Een worker beheert de open wijzigingen van de fabriek.** `handoff-writer` bepaalt elke ronde wat landt, wat dicht kan en wat voor een mens is. Goedgekeurde cataloguspakketten gaan mee met de dagelijkse promotie; de README kan niet meer botsen. Zie voorstel 0006.
- **Een ronde start zelf de volgende.** GitHub sloeg geplande rondes over, waardoor de fabriek stilviel. Hoogstens één keer per uur en nooit twee ketens naast elkaar. Zie voorstel 0005.
- **De bouwer krijgt grotere modellen en betere feedback.** Schrijver en tester zijn groter, en horen bij een herkansing welk veld fout was, met hun eigen vorige code erbij. In een meting met tien opdrachten slaagden 26 van 30 bouwen, tegen ongeveer een derde eerder. Zie voorstel 0004.
- **De codeschrijver krijgt geen kennisnotities meer.** Een notitie die niet bij de opdracht paste, liet een bouw vijf van de vijf keer mislukken. De notities worden nog wel opgezocht en vastgelegd.
- **De README volgt het gebruik van workers.** `main` wordt ook bijgewerkt als een rol een andere status krijgt, nog steeds hoogstens één keer per dag.
- **Een nieuwe catalogusrol laat de tests niet meer falen.** Twee tests gingen uit van precies drie bewaarde pakketten.
- **Kennisgeheugen, Engelse README en een ronde per uur.** De bouwer zoekt korte notities op, met bron en hash. GitHub probeert elk uur een ronde. De grenzen per dag blijven gelijk.
- **De fabriek werkt met haar eigen workers.** Toegelaten workers helpen kiezen wat er gebouwd wordt en controleren de builds. Elk antwoord wordt nagerekend en krijgt een ontvangstbewijs. README en organogram komen uit dezelfde gegevens. Zie voorstel 0003.
- **Zelfstandige kringloop.** EAIwork bewaart gekeurde workers op een eigen branch, controleert ze elke ronde, bouwt kapotte opnieuw en brengt een geteste set hoogstens één keer per dag naar `main`. Uit tot `AUTONOMY_ENABLED` op `true` staat. Grenzen: voorstel 0002.
- **Eerste zetje voor zelfstandig bouwen.** Zes startcontracten met de hand, contracten van een model in drie stappen, testinvoer die fouten beter opspoort en een poort die ook fouten in korte code inbouwt.
- **Autonomiepoort in proefstand.** Een vaste controle zonder taalmodel beoordeelt gebouwde workers en moet 40 vastgelegde foute kandidaten blijven weigeren. De poort mergt nog niets.
- **Codeschrijver voor onbekende rollen.** Eén lokaal model schrijft de code, een ander een eigen versie; op nieuwe invoer moeten ze hetzelfde antwoorden. De code draait in een container die de verwachte antwoorden niet kent. Het resultaat is alleen een artifact.
- **Startgids en rustiger beginscherm.** `docs/START-HIER.md` legt drie manieren van starten uit. Het lokale beginscherm toont eerst wat je kunt doen; de uitgebreide overzichten staan ingeklapt.
- **Strikt bouwcontract.** Een rolvoorstel wordt een gesloten contract met vormen, voorbeelden en foutgevallen, of het wordt geweigerd met een vaste reden. Zie `docs/autonomous-builder.md`.
- **Een geweigerde start laat een spoor na.** Weigert EAIwork een taak of een automatische uitvoering, bijvoorbeeld omdat de missie gepauzeerd is, dan staat dat nu in `refused-starts.jsonl` naast het operationslog: wie, welke taak, welke reden en na welke logregel. Voorheen was een weigering achteraf niet te onderscheiden van stilte. Het operationslog zelf verandert niet. De missietrace toont de weigeringen en `/ops/verify` controleert de keten.
- **Uitvoering wordt bewijs via een regel.** Met een codewerkmap krijgt de bewijsweergave één extra vraag: heeft elke toegepaste codewijziging een geslaagde afgeschermde test voor precies de toegepaste bytes? Een vaste regel over het operationslog beantwoordt die. Klopt de regel, dan is de vraag `proven` met het operationslog als geregistreerde bron. Wordt er een ongeteste wijziging toegepast, dan vervalt het bewijs vanzelf; het komt terug zodra de regel weer klopt. Geen persoon en geen model zet die status.
- **Een controle heeft één actuele uitslag.** Naast `check.passed` bestaat nu `check.failed`. De laatste uitvoering van een controle vervangt de vorige, dus een mislukte controle trekt een bewijs in en een latere geslaagde zet het terug (vectors 029 en 030).
- **Geen nep-geslaagde tests meer.** Voorgestelde code kon `assert` of `node:test` uitschakelen en dan slagen met een fout resultaat, via een gewone import, een berekende import, `process.getBuiltinModule` of de Function-constructor. De testomgeving wordt nu bevroren voordat er voorgestelde code laadt; elke route laat de test falen. Een vooraf-controle weigert de directe vormen al voordat Docker start.
- Automatische controles draaien ook bij het opstarten van de server, zodat een vervallen bewijs na een crash niet blijft staan.
- **Dashboard, na een volledige doorloop als gebruiker met echte Docker-tests:**
  - Na het verversen van de pagina verdween de ja/nee-keuze terwijl de test geslaagd was. De keuze blijft nu staan.
  - Een voorstel binnen een lopende opdracht toonde twee tegenstrijdige testregels. Er staat er nu één.
  - Na afloop zie je in Codeworker het bewijs van het werk, met een knop naar de bewijsweergave.
  - Een nieuwe gebruiker had geen tekstworkers en kon geen teksttaak uitvoeren. Eén knop voegt de twee ingebouwde toe; de server test ze eerst.
  - De link uit de terminal verbindt direct. Het token staat in het fragment en verdwijnt uit de adresbalk.
  - Het verbindingenblok klapt in als alles bereikbaar is; een kapot icoon en ongestijlde invoervelden zijn hersteld; een afgeronde teksttaak toont geen startknoppen meer.
- Acht eenmalige preview-releaseworkflows met schrijfrechten zijn verwijderd; ze hoorden bij al samengevoegde branches.
- README: één overzicht om lokaal te starten. `docs/index.md` dekt alle documenten.


## 0.2.0-rc.1 (13 november 2026, kandidaatversie)

- De bewijsstatus wordt opnieuw berekend uit herleidbare bronnen, waarnemers, expliciete controle-invoer en geldigheid. Oude logregels zonder geregistreerde bron tellen niet als onafhankelijke bevestiging.
- Het dashboard toont de onderbouwing van een status, verlopen controles en voorstellen die een persoon moet bekijken.
- De lokale ontwikkelstapel voegt afgebakende opdrachten, codevoorstellen, menselijke goedkeuring, Docker-controles en een aparte productproef toe.
- Een lege of overgeslagen Node-test mag niet als geslaagd Docker-bewijs worden geregistreerd.
- De codeplan-API toont een controleerbare, beperkte testverklaring voor de exacte geplande bron- en testbestanden. Een ongeteste wijziging maakt die verklaring ongeldig.
- De gewone CI voert ook echte Docker-proeven uit. De eerste productproef gebruikt een nagebootst Ollama-antwoord; zij meet niet of een echt model zelfstandig goede code schrijft.

Dit is een releasekandidaat, geen publicatie of bewijs dat alle ontwikkelfasen voltooid zijn. De niet-lineaire aftakkingen van de concept-PR's zijn niet automatisch samengevoegd.

## 0.1.0 (6 oktober 2026)

Eerste uitgave van de bewijsgerichte werkbank met gevalideerde events, afgeleide status, beperkte toegangsrechten en ondertekende logankers. Zie [releaseverslag](docs/releases/v0.1.0.md).
