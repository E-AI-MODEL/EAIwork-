# Zelfstandige bouwer

EAIwork gaat nieuwe workers zelf bouwen, keuren en herstellen. Een model mag voorstellen; alleen een vaste controle zonder taalmodel mag iets toelaten.

## Contract

`packages/operations/src/build-contract.ts` maakt van een rolvoorstel een gesloten contract:

- twee vormen, voor invoer en uitvoer, met grenzen aan elke waarde;
- drie tot acht uitgewerkte voorbeelden die niet allemaal hetzelfde antwoord hebben;
- invoer die de juiste vorm heeft maar toch geweigerd moet worden;
- geen rechten.

Onvolledige, tegenstrijdige en dubbele contracten worden geweigerd. Een rol die bijvoorbeeld webtoegang nodig heeft, wordt ook geweigerd: een rekenworker kan dat werk niet doen. Een model krijgt na een weigering alleen een vaste foutcode terug en heeft drie pogingen.

Een geldig contract bewijst niet dat de rol nuttig is of dat de voorbeelden inhoudelijk kloppen.
