# Proef: 100 kleine worker-kandidaten

GitHub bouwt 100 afzonderlijke TypeScript-pakketten uit tien begrensde bewerkingsfamilies, elk met tien instellingen. Dit zijn geen honderd nieuwe catalogusrollen. Hun fase en taaktype staan in het indexbestand. Taken die gegevens, bronnen of uitvoerrechten buiten hun contract vragen, vallen niet onder deze proef.

Elk pakket bevat `worker.ts`, `contract.json`, `manifest.json` en een apart `certificate.json`. De Builder voert de gegenereerde code uit vóór ondertekening. Het certificaat bindt bron, contract, versie en fixture-resultaat. Een tweede GitHub-job krijgt alleen de publieke testsleutel, controleert de exacte bytes en draait een tweede set gevallen op onafhankelijk geregenereerde code. Hij registreert, activeert en publiceert geen worker.

Het artifact `candidate-worker-code` bevat de broncode, testcertificaten, index en publieke testsleutel. Geen privésleutel. De geplande ronde staat op 04:37 UTC; hij kan pas vanaf de standaardbranch lopen. De public-pilot en het normale register blijven de route naar inzet.
