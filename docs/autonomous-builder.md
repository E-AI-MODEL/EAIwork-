# Zelfstandige bouwer

EAIwork gaat nieuwe workers zelf bouwen, keuren en herstellen. Een model mag voorstellen; alleen een vaste controle zonder taalmodel mag iets toelaten.

## Contract

`packages/operations/src/build-contract.ts` maakt van een rolvoorstel een gesloten contract:

- twee vormen, voor invoer en uitvoer, met grenzen aan elke waarde;
- drie tot acht uitgewerkte voorbeelden die niet allemaal hetzelfde antwoord hebben;
- invoer die de juiste vorm heeft maar toch geweigerd moet worden;
- geen rechten.

Onvolledige, tegenstrijdige en dubbele contracten worden geweigerd. Een rol die bijvoorbeeld webtoegang nodig heeft, wordt ook geweigerd: een rekenworker kan dat werk niet doen. Een model krijgt na een weigering alleen een vaste foutcode terug en heeft drie pogingen.

`contract-drafter.ts` laat een lokaal model (`qwen2.5-coder:7b`) het contract in drie stappen maken. Eerst kiest het één smalle regel en een platte lijst velden; vaste code maakt daar de vormen en grenzen van. Daarna rekent het voorbeelden uit. Tot slot beantwoordt het dezelfde invoer opnieuw zonder de eerste antwoorden te zien. Alleen gelijke antwoorden blijven over. Dat haalt rekenfouten weg, maar geen misverstand dat het model twee keer heeft.

Zo'n worker krijgt een naam als `contradiction-reviewer-part-1a2b3c4d` en neemt nooit de catalogusrol zelf in. In de eerste proef noemde het model een vergelijking van twee teksten namelijk een controle op tegenspraak. De code was goed getest, maar de naam beloofde te veel. De poort toetst code tegen het contract; of het contract zinvol is, blijft een aparte vraag.

**Startvoorraad.** `seed-contracts.ts` bevat zeven contracten die met de hand zijn geschreven, zonder code. Elk contract dekt één mechanisch deel van een catalogusrol, niet de hele rol. De controle op tegenspraak vindt bijvoorbeeld ongelijke waarden, geen tegenspraak in betekenis.

Een geldig contract bewijst niet dat de rol nuttig is of dat de voorbeelden inhoudelijk kloppen.

## Codeschrijver

`packages/operations/src/autonomous-builder.ts` bouwt één worker met twee lokale modellen uit verschillende families:

- **De schrijver** (`qwen2.5-coder:7b`) ziet het contract en schrijft één JavaScript-functie.
- **De tester** (`gemma3:12b`) ziet hetzelfde contract, maar niet de code. Hij schrijft een eigen versie, die eerst zelf aan het contract moet voldoen.

Een vast programma maakt 48 nieuwe invoeren en bewaart er twaalf: die waarmee de meeste ingebouwde fouten in de versie van de tester opvallen. De code van de schrijver speelt bij die keuze geen rol. De versie van de tester beantwoordt die, en de code van de schrijver moet dezelfde antwoorden geven. Geen van beide modellen hoeft dus uit het hoofd te rekenen. De antwoorden worden als gegevens bewaard, niet als testprogramma.

De schrijver hoort precies welk voorbeeld uit het contract fout ging. Van de gevallen van de tester hoort hij alleen het aantal, anders kan hij de antwoorden overnemen. Na drie mislukte pogingen blijft de rol ongebouwd. Zijn alle antwoorden goed, maar maakt een deel van de code geen verschil, dan krijgt de schrijver die eigen regels terug om te vereenvoudigen.

`isolated-candidate.ts` draait de code in een container zonder netwerk, schrijfrechten of omgevingsvariabelen van de host. De container krijgt alleen invoer. De verwachte antwoorden blijven erbuiten, dus code kan geen geslaagde test voorspiegelen. Alles wordt twee keer gevraagd, in omgekeerde volgorde, zodat geheugen of toeval zichtbaar wordt.

De workflow `autonomous-builder` probeert dit ieder uur om minuut 47 UTC voor een vaste ijkrol, hoogstens twee startcontracten en één ontbrekende catalogusrol. De ijkrol heeft een contract dat met de hand is geschreven; zo is te zien of een mislukking aan het contract of aan de code ligt. Een bouw levert een artifact op; de afzonderlijke kringloop kan een toegelaten pakket bewaren en binnen de bestaande grenzen promoveren. Een geweigerde bouw is een geldige uitkomst en laat de workflow niet falen.

**Grens:** als beide modellen dezelfde fout maken en de voorbeelden die niet raken, blijft die onopgemerkt. Modellen delen fouten (`kim-2025` in de [bibliografie](../evidence/bibliography.yaml)). Of twee families dat hier genoeg verkleinen, is niet gemeten.

## Poort

`packages/operations/src/autonomy-gate.ts` beslist zonder taalmodel. De poort gelooft niets wat een kandidaat over zichzelf zegt en stelt alles opnieuw vast:

1. **Paden:** precies vier nieuwe bestanden in `generated/workers/<rol>/`, verder niets.
2. **Contract:** opnieuw gelezen, zonder rechten en geen dubbel gedrag.
3. **Code:** één functie zonder imports, netwerk, tijd, toeval of toegang tot het proces.
4. **Testgevallen:** volledig en niet overgenomen uit de voorbeelden.
5. **Bouwverslag:** hoort bij precies deze bytes; schrijver en tester zijn verschillende modellen.
6. **Antwoorden:** alles opnieuw gedraaid, twee keer, in omgekeerde volgorde.
7. **Fouten inbouwen:** de code wordt tot 24 keer bewust kapotgemaakt. De testgevallen moeten minstens 80% daarvan merken. Niet 100%, want sommige wijzigingen veranderen niets aan het gedrag.

Daarna telt het beleid: `AUTONOMY_ENABLED` moet precies `true` zijn en er mogen maximaal drie workers per dag bij. Werkt de sandbox niet, dan is de uitslag `unavailable` en nooit een goedkeuring.

`conformance/gate/refused.json` bevat 40 foute en vijandige kandidaten met de verwachte reden. Die lijst mag alleen groeien. CI draait ze allemaal in echte containers.

**Wat de poort niet bewijst:** dat het contract verstandig is, dat de worker nuttig is, of dat de modelnamen in het bouwverslag kloppen. Die laatste moeten later uit de workflow-run zelf komen. Een toegelaten worker hoort ook in gebruik in de container te blijven.

## Kringloop

Een ronde op `main` start zelf de volgende, een uur na zijn eigen begin. GitHub probeert het daarnaast ieder uur om minuut 47 UTC, maar slaat veel rondes over. Staat er al een ronde klaar, dan komt er geen tweede bij. Zet je `AUTONOMY_ENABLED` uit, dan stopt de keten. Een ronde doet dit:

1. **Bewaken.** Zakt `main` na de laatste promotie twee keer voor zijn tests, dan wordt precies die promotie teruggedraaid.
2. **Plannen.** De fabriek kiest met haar eigen workers wat er gebouwd wordt, hoogstens twee startcontracten per ronde. Kapotte gaan voor. Zie hieronder.
3. **Helen.** Elke bewaarde worker wordt opnieuw gedraaid. Klopt er iets niet, dan gaat hij uit en wordt hij opnieuw gebouwd volgens hetzelfde contract. Na drie mislukte reparaties wacht hij op een mens.
4. **Controleren, keuren en bewaren.** Alleen builds die de controle met eigen workers doorstaan, gaan naar de poort. Wat daar doorheen komt, gaat naar de branch `autonomy/workers`, met een regel in `generated/ledger.jsonl`.
5. **Promoveren.** Hoogstens één keer per dag gaat de set naar `main`, nadat alle tests op precies dat resultaat zijn geslaagd. Dat gebeurt alleen als de set zelf verandert of als een rol een andere status krijgt, bijvoorbeeld omdat een worker voor het eerst wordt gebruikt. Goedgekeurde pakketten uit eigen open wijzigingen gaan dan mee.
6. **Opruimen.** Staan alle pakketten van zo'n wijziging op `main`, dan sluit de fabriek die pull request.

De status van een worker staat nergens opgeslagen, maar volgt uit het logboek. Dat logboek heeft een hashketen, geen aparte handtekening.

**Aan en uit.** Zet onder Settings > Secrets and variables > Actions > Variables de variabele `AUTONOMY_ENABLED` op `true`. Elke andere waarde stopt de kringloop vóór de volgende ronde. Een ronde die al loopt, maakt zijn werk af.

**Na een stop.** Start de workflow `autonomous-builder` met de hand en vul bij `resume` de naam van de worker in, of `promotion` na een teruggedraaide promotie.

**Nog niet aanwezig.** Buiten de fabriek gebruikt niets deze workers. Er is geen terugval op een oudere versie: een kapotte worker is uit tot de reparatie slaagt. Bestaande code verbeteren doet deze kringloop niet.

## Eén worker beheert de open wijzigingen

De catalogusrol `handoff-writer` krijgt elke ronde de feiten over alle open pull requests en deelt ze in:

- **Landen:** een eigen wijziging met pakketten die `main` nog mist.
- **Sluiten:** een eigen wijziging waarvan alles al op `main` staat.
- **Laten liggen:** al het andere. Dat blijft voor een mens.

`factory-changes.ts` stelt de feiten vast en rekent het antwoord na. Een eigen wijziging komt van de fabriek zelf en bevat alleen hele cataloguspakketten die byte voor byte gelijk zijn aan een beoordeeld recept, plus de README. De titel en de tekst van een pull request spelen geen rol. Bij een fout antwoord gebeurt er die ronde niets en gaat de worker uit voor reparatie. Zolang de worker nog niet bestaat, beslist de vaste regel en staat hij als gat in de achterstand.

De README uit de pull request wordt nooit overgenomen, maar opnieuw gemaakt. Daardoor kan hij niet meer botsen. Nieuwe pakketten doen in de volgende ronde meteen mee, als de fabriek er een taak voor heeft.

## De fabriek meldt het als ze stilstaat

Mislukken drie rondes op rij, of start er vier uur geen ronde, dan opent de fabriek één issue met de mislukte job, de stap en de namen van de gezakte tests. Zolang het probleem duurt, werkt ze dat issue stil bij. Alleen een andere oorzaak geeft een nieuw bericht. Na een geslaagde ronde sluit het issue vanzelf.

Elke ronde meldt haar eigen uitslag. Een aparte workflow, `factory-watch.yml`, kijkt ook als er helemaal geen rondes meer starten. De melding herstelt niets.

## De fabriek gebruikt haar eigen workers

`factory-round.ts` verdeelt het denkwerk van een ronde over toegelaten workers. De bestaande `selectWorker` kiest wie een taak kan, en de bestaande missieregels bewaken volgorde en afhankelijkheden.

| Stap | Taak | Worker nu | Wat het antwoord beslist |
| --- | --- | --- | --- |
| Plan | Lokaal werk scheiden van werk dat een besluit vraagt | `risk-planner` | Alleen lokaal werk mag gekozen worden |
| Plan | Voortgang van vorige builds samenvoegen | `phase-integrator` | De voorrang van elke rol |
| Plan | Kiezen binnen het budget | `resource-planner` | Welke builds starten |
| Controle | Vorm van bouwverslagen | `schema-check` | Een misvormd verslag gaat niet door |
| Controle | Startcontract, verslag en pakket vergelijken | `consistency-checker` | Bij onenigheid gaat de build niet door |
| Controle | Gepland tegen geleverd | `delivery-check` | Wat opnieuw moet |
| Controle | Eén geordende achterstand maken | `result-integrator` | De volgorde bij bijna gelijke voorrang in de volgende ronde |
| Controle | Volledigheid van herkomst | nog geen pakket | Staat als ontbrekende vaardigheid in het logboek |

Dit is rekenwerk, geen inhoudelijk toezicht. Vaste code leest de feiten, controleert elk antwoord en voert uit.

- **Precies welke worker.** Naam, versie, bronhash, contracthash en het logboek of certificaat dat ervoor instaat. Afwijkende bytes draaien niet.
- **Hoe hij draait.** In dezelfde afgesloten container als de poort, met alleen de invoer.
- **Fout antwoord.** De taak mislukt en alles wat ervan afhangt blijft staan. Een zelfgebouwde worker gaat dan uit en wordt opnieuw gebouwd.
- **Ontbrekende worker.** Dan geldt een vaste standaardregel en komt de vaardigheid als ontbrekend in het verslag.
- **Ontvangstbewijs.** `generated/receipts/` bewaart per ronde de invoer, uitvoer, hashes, controle en beslissingen, in een keten.

Het plan toont ook wat er zonder voortgangsmeting gekozen zou zijn (`withoutProgress`). Zo is te zien of een worker echt verschil maakte.

## Verhouding tot bestaande afspraken

- **Geen `proven`.** Een geslaagde poort is een codetest en geeft nooit het bewijslabel `proven`. Zie de [roadmap](first-product-roadmap-2026-11-11.md).
- **Geen rechten door een test.** Een toegelaten worker krijgt geen publicatie- of productierechten. Rekenen voor de fabriek zelf, in de container, valt onder [voorstel 0003](../proposals/0003-factory-uses-its-workers.md). Zie het [productcontract](dashboard-product-contract-v0.1.md).
- **Herstel stopt na drie mislukte pogingen.** Het defecte onderdeel blijft dan uit tot iemand beslist. Ander werk gaat door.
- **Naar `main` binnen grenzen.** [Voorstel 0002](../proposals/0002-autonomous-workers.md) zegt wat zonder mens mag en wat niet.
- **Naast de catalogusfabriek.** Die bouwt vaste, beoordeelde recepten. Deze bouwer schrijft nieuwe code en heeft daarom een eigen sandbox en poort. Beide laten vrijgave aan het register.
