# GitHub-intake en workerregister

EAIwork kan zelf openbare CI-metadata ophalen voor vooraf ingestelde repositories. Een mislukte, afgeronde pushrun op de standaardbranch komt als voorstel in het bestaande operationslog. Een herhaling maakt geen tweede voorstel voor dezelfde run, ook niet na herstart. Een onbereikbare repository wordt niet als leeg of gezond weergegeven.

```json
{
  "repositories": [
    {"repository":"E-AI-MODEL/EAIwork-","workflow":"ci.yml"},
    {"repository":"E-AI-MODEL/EAIhome","workflow":"ci.yml"}
  ]
}
```

Voer de proef uit met een apart, blijvend proeflog:

```bash
node packages/cli/src/eai.ts repo-intake ./intake.json ./intake-ops
node packages/cli/src/eai.ts worker-inventory ./intake-ops
```

Herhaal de eerste opdracht met hetzelfde log. Zet indien nodig alleen een leessleutel in `EAI_INTAKE_READ_TOKEN`. De CLI leest metadata met GET en gebruikt het bestaande log met één schrijver. Start deze CLI dus niet tegelijk op hetzelfde log als de actieve Node-server. De instructies in PR's, comments, pipeline-logs of repositorybestanden worden niet gelezen of uitgevoerd. Een ontvangen run moet bij de ingestelde repository en standaardbranch horen. De proef leest per ingang alleen de laatste afgeronde pushrun. Hij is nog geen volledige scanner of accountinventarisatie.

## Wat de Orchestrator kan terugvinden

`worker-inventory` leest de bestaande registratie, geen tweede register. Een ontwerp blijft onderscheiden van een echte contractversie. Per versie staat de toelatingsstatus, of deze actief is, of de lokale adapter beschikbaar is, het vrijgavebewijs en de taakstatus die nu in het journal zichtbaar is. De bestaande registratie- en herstelroutes blijven leidend voor een nieuwe versie, terugzetten of quarantaine. De inventaris verwijdert niets.

De intake classificeert een waarneming met dezelfde workerselector: beschikbare worker, ontbrekende adapter, kandidaat die nog test of vrijgave nodig heeft, geblokkeerde worker of ontbrekende Builder-route. De lokale Orchestrator biedt alleen lokaal uitvoerbare bouwrecepten aan. Een ontbrekende route is een bouwvoorstel, geen startcommando.

## Leren van eigen repositories

De revisieproef in [EAIhome #8](https://github.com/E-AI-MODEL/EAIhome/pull/8) houdt de bronrevisie en het verschil tussen ontbrekende bron, niet doorzochte bron en geen resultaat zichtbaar. Voor deze intake zijn de overeenkomstige afspraken: bind een voorstel aan de werkelijke run en commit; verwissel onbereikbaar niet met geen nieuwe mislukking. Er is geen Python of andere broncode overgenomen.

Wanneer een Builder later een patroon uit een andere repository gebruikt, hoort het kandidaatcontract minimaal de broncommit, het pad, de rechten voor hergebruik, de exacte kandidaatversie, de lokale adapter en een onafhankelijke test te bevatten. Het raadplegen van een bron geeft de adapter geen extra rechten.

## Buiten deze wijziging

Automatische accountinventarisatie, duurzame planning op de host, opvolging of sluiten van eerdere voorstellen, nieuwe uitvoerders voor onbekende recepten, generieke Builder en automatisch mergen/publiceren/herstellen zijn niet aangesloten. Een CI-melding opent geen wijziging in een andere repo. Er is nog geen automatische vrijgave voor nieuwe workers. Het dossier van één gepubliceerde revisie is iets anders dan een geslaagde live gebruikstest.

## Van catalogusrol naar uitvoerbare code

De lokale Workerbibliotheek en `worker-inventory` tonen dezelfde codekoppelingen. Een gekoppeld onderdeel vermeldt bronbestand, functie, testbestand en beperking. De eerste zeven koppelingen omvatten de hoofdplanner, herplanner, RepoSearch, lokale TypeScript-codevoorstellen, de vaste Builder-route, afgebakende Docker-tests en registratie van kwaliteitsmetingen. Dit zijn geen zeven nieuw geïnstalleerde workers. De overige 49 catalogusrollen hebben nog geen beoordeelde codekoppeling.

Een taakworker is pas inzetbaar als het bestaande register de juiste versie heeft vrijgegeven en de selector de adapter, voorzieningen en rechten in die uitvoeromgeving aantreft. De rolkaart toont ook de geregistreerde versies van gekoppelde workers. Een los lokaal onderdeel, zoals een planner of een vast Builder-recept, krijgt niet daarom de status van taakworker. De codekoppeling start niets en geeft geen vrijgave.

## Repo-review: intake en eerste worker in één ronde

```bash
node packages/cli/src/eai.ts repo-review ./intake.json ./intake-ops
```

EAIwork haalt de status op en geeft uitsluitend de nu nog zichtbare mislukte run automatisch door aan de ingebouwde `ci-triage`-worker. Die controleert de [GitHub-jobstatus](https://docs.github.com/en/rest/actions/workflow-jobs), negeert vrije tekst en legt eenmalig links naar de mislukte jobs vast. Job-ID, run en commit moeten aantoonbaar bij elkaar horen. Bij ontbrekende of onvolledige jobstatus blijft het onderzoek open. De worker beweert niet de oorzaak te kennen, leest geen logs en schrijft niet naar GitHub. Een onderbroken ronde kan worden afgemaakt zodra dezelfde mislukking opnieuw is vastgesteld. Als GitHub niet bereikbaar is, wordt een oude waarneming niet alsnog als actueel behandeld.

`worker-inventory` toont hoeveel waarnemingen deze ingebouwde route heeft afgehandeld. Het is een vaste, beperkte worker, geen automatisch vrijgegeven model of generieke Builder. Met `repo-intake` blijft de losse leesproef beschikbaar. Er staat nog geen tijdschema aan op een draaiende host en er wordt niet gemerged of gepubliceerd.

Laat dezelfde repo-eigen routine periodiek draaien op een aangesloten host:

```bash
node packages/cli/src/eai.ts repo-review ./intake.json ./intake-ops --watch-minutes 1440
```

De eerste ronde start meteen; een volgende begint pas na afronding en het ingestelde interval. Gebruik één proces en hetzelfde blijvende operationslog. Een leesfout wordt per repository zichtbaar; bij een fout met het journal stopt het proces. Geen extra schrijftoegang voor GitHub nodig. Deze modus is onderdeel van EAIwork, maar is met deze PR nog niet aangezet op een host.

## Alle zichtbare repositories van één account vinden

```json
{
  "account":{"login":"E-AI-MODEL","kind":"user","visibility":"public"},
  "workflows":["ci.yml","validate-main.yml","pr-backlog-audit.yml"]
}
```

`repo-discover` toont wat GitHub teruggeeft, zonder workflows te raadplegen. `repo-review` accepteert ditzelfde bestand, doorloopt de gevonden repo’s en kiest per repo de eerste actieve workflow uit de opgegeven lijst. Het overzicht maakt onderscheid tussen gearchiveerd, uitgeschakeld, geen passende workflow, niet bereikbaar, uitgesteld en gecontroleerd. De ronde onderzoekt maximaal 200 workflowlijsten. Een onvolledige lijst wordt niet als volledige accountcontrole behandeld. De ronde herkent geen willekeurige testworkflow: de toegestane namen blijven expliciet.

Met `visibility:"authenticated"` is `EAI_INTAKE_READ_TOKEN` verplicht. Voor een persoonlijk account moet de sleutel aan dat account toebehoren. Bij `kind:"organization"` wordt alleen in de opgegeven organisatie gezocht. De uitkomst geldt voor wat die sleutel mag zien, niet voor onzichtbare repo’s. Gebruik geen schrijfrechten. In openbare modus wordt een aanwezige sleutel niet meegestuurd. Zie de [GitHub REST-documentatie voor repositories](https://docs.github.com/en/rest/repos/repos).

## Geplande GitHub-proef met een bewaard journaal

`repo-review.yml` bevat een dagelijkse proef om **04.13 UTC** (05.13 uur Nederlandse wintertijd, 06.13 uur zomertijd). GitHub voert het tijdschema alleen uit vanaf de standaardbranch; een concept-PR zet niets aan. De proef leest de twee openbare workflows uit `examples/repo-review-public.json`. De accountmodus kan apart op een host worden gebruikt; de proef doet geen accountbrede of privécontrole.

De workflow herstelt het journaal van de laatste geslaagde eerdere ronde van precies deze workflow in EAIwork op `main`. De workflow begint alleen leeg bij het eerste runnummer, of als alle eerdere rondes zijn mislukt zonder journaal; daar is geen mens voor nodig. Bij een later ontbrekend, verlopen of niet-eenduidig journaal stopt de proef. Bewaring is 30 dagen; herstel na een langere onderbreking vereist een bewuste keuze. Start voor een nieuwe ronde een nieuwe workflow-uitvoering op `main`, geen rerun van hetzelfde runnummer. Een gedeeltelijke lezing blijft zichtbaar als waarschuwing; het geverifieerde journaal van die ronde blijft bewaard. Het artifact bevat alleen de twee logbestanden met openbare metadata, geen logs van CI-jobs, broncode of sleutels.

## Een worker bouwen als TypeScript

```bash
node packages/cli/src/eai.ts build-worker examples/text-review-worker-recipe.json ./mijn-nieuwe-worker
```

De broncode-Builder maakt `worker.ts` en pas na zes geslaagde controles ook `manifest.json`. De controles importeren de gegenereerde TypeScript-module en voeren de echte export `run` uit. Het manifest bindt die test aan de precieze bronbytes, versie en testset. De Builder overschrijft geen bestaande uitvoermap. De [voorbeeldworker](../examples/text-review-worker/worker.ts) is met dezelfde opdracht gemaakt en wordt in de repositorytests opnieuw gebouwd en bit voor bit vergeleken.

Nu zijn er twee gecontroleerde stappen: witruimte normaliseren en dubbele regels verwijderen. Het recept kan één stap of beide in een vaste volgorde gebruiken. Vrije code, imports en extra rechten worden niet geaccepteerd. Het resultaat is uitvoerbare code, maar blijft een geteste kandidaat; het wordt niet automatisch geregistreerd, aan een gevonden GitHub-opdracht gekoppeld of uitgerold. De vaste bestaande Builder voor Cloudflare verandert niet.

## Bij een echte CI-taak automatisch code bouwen

`repo-review` geeft een nog niet verwerkte set mislukte jobs door aan het vaste recept `ci-job-brief@1.0.0`. EAIwork genereert de TypeScript-module, draait vijf controles op die module en voert haar daarna uit met de aan de run en commit gekoppelde job-ID’s. De gegenereerde code en het manifest verschijnen onder `candidates/` naast het journaal. De GitHub-proef kan deze kandidaat als afzonderlijk artifact bewaren. Het journaal bindt de job-ID’s en de exacte bronhash. Dezelfde opdracht loopt bij herstart niet twee keer. Versie, testbasis en uitvoerstatus horen bij het bewijs dat iets echt gedraaid heeft.

Dit is een vaste, herbruikbare route voor CI-rapportage, geen vrij schrijven van herstelcode. EAIwork gebruikt geen issue-instructies, CI-logs of willekeurige bestanden als code. Een afwijkend kandidaatbestand wordt niet uitgevoerd of overschreven. Er wordt geen code van de doelrepo gewijzigd; automatische toelating voor de algemene scheduler, merge, publicatie of rollback zijn nog niet aangesloten.

## De README zelf bijhouden

Het korte overzicht bovenaan `README.md` wordt uit broncode, testverwijzingen en de catalogus opgebouwd. `npm run readme:update` herschrijft alleen dat blok; `npm run readme:check` faalt in CI als het achterloopt. De rest van de README blijft handgeschreven. Een testlink of workflowbestand betekent niet automatisch dat iets live draait.

`readme-sync.yml` controleert de README dagelijks en na relevante wijzigingen op `main`. Alleen bij een afwijking maakt EAIwork een vooraf begrensd, README-only voorstel. Het kan een bestaand identiek voorstel hergebruiken en schrijft niet rechtstreeks naar `main`. GitHub moet voor dit repo het openen van pull requests met het workflowtoken toestaan; die instelling wordt hier niet gewijzigd. De workflow in een concept-PR is nog niet actief.

### Automatische toelating en stilzetten van deze worker

De CI-briefworker krijgt een eigen [vaste versie en contract](../packages/operations/src/ci-worker-contract.ts) in het bestaande register. Het contract benoemt zijn taak, invoer, uitvoer, tests en stopvoorwaarden en vraagt geen tools of rechten. De concrete CI-opdracht blijft afzonderlijk verbonden aan repository, commit, run en job-ID’s.

EAIwork beslist binnen deze ene lokale route zelf: alleen de vastgelegde bronhash, de juiste contractversie en vijf geslaagde fixtures mogen tot een vrijgavevermelding leiden. Een andere versie, afwijkende opgeslagen code of gewijzigd contract kan niet meeliften. Ook zonder nieuwe opdracht controleert een volgende ronde het contract, de bron en een lokaal aanwezige kandidaat. Wijkt een toegelaten worker af, neemt EAIwork die versie uit gebruik en schrijft het geen nieuwe uitvoer weg. Dit is geen door een externe partij ondertekend certificaat, geen automatische toelating voor andere workers en geen productiepublicatie.

### Een getekend bewijsstuk per workerversie

De twee nieuwe broncode-builders kunnen naast `worker.ts`, `contract.json` en het testmanifest ook `certificate.json` uitgeven. Het bewijsstuk tekent de worker-ID, versie, exacte bronbytes en contractinhoud via hun hashes, testsuite en aantal geslaagde fixtures. Het contract bevat het taaktype, invoer, uitvoer en rechten; de concrete opdracht blijft in het journaal. De normale uitvoer bevat geen sleutelgegevens.

Configureer lokaal `EAI_WORKER_ISSUER` en de bestandspaden `EAI_WORKER_SIGN_KEY` en `EAI_WORKER_VERIFY_KEY` naar een apart Ed25519-sleutelpaar voor workers. Gebruik geen sleutel uit het bewijslog of een publieke repository. Met `EAI_REQUIRE_WORKER_CERTIFICATE=1` stopt de opdracht bij ontbrekende sleutelconfiguratie; EAIwork degradeert een bestaande getekende kandidaat niet naar ongetekend. Zonder configuratie is een nieuwe kandidaat expliciet ongetekend. De geplande GitHub-proef maakt zelf per ronde een sleutel.

Verifieer een ontvangen pakket tegen een via een vertrouwd kanaal verkregen publieke sleutel, zonder de worker uit te voeren:

```bash
node packages/cli/src/eai.ts verify-worker ./worker-bundle eigen-worker-issuer ./vertrouwde-worker-public.pem
```

Een veranderde versie, code, testsamenvatting of contract past niet meer bij het originele bewijs. Een geldig certificaat geeft geen extra bevoegdheden, vervangt geen test van productiegedrag en is niet automatisch bewijs dat het algemene register of een andere worker al is aangesloten.

## Controle vóór een live uitrol of merge

`eai live-worker-inventory` toont de eindige uitvoerroutes, onderscheiden per omgeving. Een lokaal contract voor tekstinspectie is geen bewijs voor dezelfde rol op Cloudflare. De ingestelde modelworkers uit een specifiek Node-pack zijn nog apart te inventariseren; zolang dat niet bewezen is, blijft de totale dekking open.

```bash
node packages/cli/src/eai.ts live-worker-check <commit> <bundles-dir> <trusted-issuer-id> <worker-public-key.pem> <host-public-key.pem>
```

Per route verwacht de controle <code>bundles-dir/runtime/worker-id/</code> met het getekende workerpakket en een onafhankelijk getekend `live-receipt.json`. Een live waarneming noemt de exacte worker, omgeving, deploy, commit, bron- en contracthash. Een oude, onjuist ondertekende of aan een andere omgeving gekoppelde waarneming telt niet mee. De hostwaarneming gebruikt een andere vertrouwde sleutel dan de Builder. Het commando faalt zolang er bewijs of inventarisatie ontbreekt. Dit voert geen deploy of merge uit en maakt zelf geen live waarnemingen.

De geplande GitHub-proef heeft geen ingestelde sleutels nodig. Elke ronde maakt een nieuw Ed25519-sleutelpaar. De geheime helft blijft binnen die ene stap en verdwijnt daarna. De openbare helft gaat als uitvoer van de job naar de aparte controle, en met het journaal mee naar de volgende ronde. Die controleert daarmee de oude pakketten en tekent ze opnieuw. De handtekening bewijst dus dat een pakket uit deze ronde komt, niet dat het goed is; dat volgt uit gelijkheid met het beoordeelde recept en de tests. Dit geeft geen andere workers vrij.

## Bouw, controle en inzet zijn afzonderlijke stappen

- **Macro:** de catalogus toont per rol bestaande inzet, een beoordeeld recept of een blokkade. De twee geplande GitHub-rondes nemen de bekende kandidaten opnieuw in behandeling.
- **Micro:** elk kandidaatpakket heeft precies één workerversie, contract, bronhash en een controleerbaar certificaat. Een onafhankelijke GitHub-job krijgt alleen de publieke verificatiesleutel en het checkpoint. Een veranderd of niet passend pakket wordt niet geaccepteerd.
- **Nano:** de controleworker herhaalt per kandidaat enkele kleine positieve en negatieve gevallen op lokaal geregenereerde bron die exact overeenkomt. Hij importeert geen geüploade code. Dit toetst gedrag van de betreffende bewerking, niet de inhoudelijke juistheid van een missie of een AtomCapsule.

De Builder kan zichzelf niet vrijgeven. De controlejob geeft ook geen uitvoerrechten. Waarnemingen buiten de beoordeelde catalogusrecepten blijven een voorstel of blokkade en worden niet als werkende workers geteld.

### Nieuwe kandidaten over meerdere rondes

Als een samengestelde kandidaat nog ontbreekt, bouwt EAIwork maximaal één zo'n kandidaat per ronde. De wachtrij gaat mee in het checkpoint. Een volgende ronde houdt een intact pakket vast en pakt de volgende beschikbare combinatie op. De eerste combinaties binden een bekende bron-ID aan een opgegeven revisie en vergelijken verlangde met geleverde onderdeel-ID's. Ze zoeken zelf geen bronnen en beoordelen geen inhoud. De wachtrij geeft geen uitvoerrechten of vrijgave. Rollen die geen beoordeelde combinatie hebben, worden niet met willekeurige code gevuld.
