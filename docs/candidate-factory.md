# Proef: 100 kleine worker-kandidaten

GitHub bouwt 100 afzonderlijke TypeScript-pakketten uit tien begrensde bewerkingsfamilies, elk met tien instellingen. Dit zijn geen honderd nieuwe catalogusrollen. Hun fase en taaktype staan in het indexbestand. Taken die gegevens, bronnen of uitvoerrechten buiten hun contract vragen, vallen niet onder deze proef.

Elk pakket bevat `worker.ts`, `contract.json`, `manifest.json` en een apart `certificate.json`. De Builder voert de gegenereerde code uit vóór ondertekening. Het certificaat bindt bron, contract, versie en fixture-resultaat. Een tweede GitHub-job krijgt alleen de publieke testsleutel, controleert de exacte bytes en draait een tweede set gevallen op onafhankelijk geregenereerde code. Hij registreert, activeert en publiceert geen worker.

Het artifact `candidate-worker-code` bevat de broncode, testcertificaten, index en publieke testsleutel. Geen privésleutel. De geplande ronde controleert elk uur op minuut 37 of er een volgende batch klaarstaat. De planning werkt alleen vanaf de standaardbranch. De public-pilot en het normale register blijven de route naar inzet.

## Drie uitvoerders boven de bewerkingsworkers

Een Planner maakt een missie en verdeelt die in fases volgens dezelfde planvalidatie als EAIwork. De Dispatcher kiest alleen een exact gecertificeerde kandidaat en geeft de uitvoer door aan een afhankelijke stap. De oplevercontrole gebruikt de hashes van de echte invoer en uitvoer om de overdracht te controleren. Zonder bewijs of bij een gebroken afhankelijkheid stopt de proef. De drie uitvoerders krijgen aparte certificaten voor hun eigen contract en ingang in de gedeelde bronmodule. De aparte GitHub-job herhaalt de proef met een andere missie. De certificaten blijven proefbewijs, geen algemene productiebevoegdheid.

## Next verified cohort

The planned workflow uses the most recent successful scheduled run on the default branch. The separate review job advances the checkpoint by one only after all 100 candidate packages pass independent checks. Missing or expired evidence stops the sequence rather than resetting it. Each cohort introduces ten different operation families, with ten parameter profiles per family. The two reviewed cohorts cover 20 operation families; the factory stops after those two instead of rebuilding equivalents. More reviewed families are needed to grow beyond this. Pull-request runs remain tests and cannot advance the scheduled sequence.

## Automatic catalogue loop

A separate hourly workflow (`:23` UTC) restores its last successful scheduled shelf. It verifies exact recipe bytes, contract, certificate and an independent fixture before each internal invocation. At most one eligible reviewed role is built per round. The dependency policy does not take arbitrary instructions from proposals. The phase planner holds dependants until the prerequisite is reviewed; the resource planner chooses within the reviewed budget. The task decomposer, once built and reviewed, turns a later role into build and review tasks; the provenance reporter checks the digest receipts in later rounds. Each round records which source hash ran, exact scoped inputs and outputs, and which dependency blocked a candidate. No receipt is inferred merely from an archive.

A successful scheduled run is followed by the separate staging workflow that rechecks data against the current main checkout, creates a content-addressed candidate branch with only exact package files and the generated README, and opens a draft PR. Duplicate trees are reused. A stale base defers staging; denied rights fail visibly. The next read-only factory round checks and restores prior candidate data; source code is freshly regenerated from its trusted reviewed recipe. Main, runtime admission and production release remain a separate decision. A test of these steps does not establish that GitHub has actually executed a scheduled cycle or allowed the write.
