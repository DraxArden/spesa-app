# 🛒 Spesa di Casa

Web app per gestire la spesa di casa, da installare sul telefono come un'app normale.

- **Case**: crei più "CASE" (es. *Casa Milano*, *Casa al mare*), ognuna con nome, icona e colore.
- **Liste della spesa**: più liste per casa, aggiunta veloce ("2 kg mele"), voci divise per reparto
  (riconosciuto in automatico, modificabile), barra di avanzamento e coriandoli quando hai preso tutto.
- **Inventario**: cosa c'è in casa, dove (Frigo, Dispensa…), quantità con + e −, scadenze evidenziate.
  Quando un prodotto finisce lo metti in lista con un tocco; dopo la spesa sposti tutto il carrello in inventario.
- **Scansione dei codici a barre**: in "In casa" inquadri i prodotti uno dopo l'altro; i nomi arrivano gratis da
  Open Food Facts senza marca (es. "Passata di pomodoro, 700 g"). I prodotti sconosciuti li scrivi una volta e la casa li impara.
- **Ricette**: oltre 200 ricette, italiane (anche abruzzesi) e dal mondo (Asia, Americhe, Europa, Africa e Medio Oriente), confrontate con quello che hai in inventario (prima quelle che usano
  cose in scadenza), ricerca per nome o ingrediente, porzioni regolabili e un tocco per mettere in lista gli ingredienti
  mancanti. Puoi aggiungere le tue ricette, che si sincronizzano con tutta la casa.
- **Importare ricette**: incolla il testo di una ricetta (da un sito, un messaggio, un PDF) oppure il **link** di un sito di
  ricette. Per i link serve il workflow `importa-ricetta` nel repository dei dati (vedi sotto): GitHub legge la pagina e in
  circa un minuto la ricetta arriva nell'app.
- **Prodotti con foto**: fotografi i prodotti che comprate di solito, così chi va a fare la spesa prende quello giusto.
- **Condivisione con QR code**: chi crea la casa mostra un QR, l'altro lo inquadra dall'app (o con la fotocamera
  del telefono) ed entra nella casa. Da lì in poi tutti vedono le stesse liste, lo stesso inventario e le stesse foto.
- **Il gattino di casa**: ogni tanto un gattino bianco con le macchie passa a trovarti: sbuca dal bordo,
  si stiracchia, rincorre una mela o un gomitolo, dà zampate alle icone o si fa un pisolino. Toccalo per un miao. Si spegne da ⚙️.
- Funziona anche **offline**: le modifiche si sincronizzano appena torna la rete.

## Come funziona la condivisione

Non c'è un server: i dati di ogni casa stanno in un **tuo repository GitHub privato** (`houses/<id>/data.json`
più le foto in `houses/<id>/photos/`). Ogni telefono li legge e li scrive tramite le API di GitHub e unisce
le modifiche voce per voce, quindi due persone possono modificare la lista nello stesso momento senza perdere nulla.

Il QR code contiene il link all'app più il nome del repository e un **token di accesso**. Chi lo scansiona può
quindi leggere e scrivere i dati: mostralo solo alle persone di casa.

## Installazione (una volta sola, circa 10 minuti)

Servono due repository: uno **pubblico** per l'app (GitHub Pages gratis funziona solo su repo pubblici)
e uno **privato** per i dati.

### 1. Pubblica l'app
1. Su GitHub crea un nuovo repository **pubblico**, ad esempio `spesa-app`.
2. Carica tutti i file di questa cartella (*Add file → Upload files*, trascina tutto, *Commit*).
3. Vai in *Settings → Pages*: in *Source* scegli **Deploy from a branch**, branch `main`, cartella `/ (root)`, *Save*.
4. Dopo un minuto l'app è online su `https://TUONOME.github.io/spesa-app/`.

### 2. Crea il repository dei dati
1. Crea un nuovo repository **privato**, ad esempio `spesa-dati`.
2. Spunta **Add a README file** (serve che il repository non sia vuoto).

### 3. Crea il token di accesso
1. Vai su *GitHub → Settings → Developer settings → Personal access tokens → **Fine-grained tokens*** → *Generate new token*.
2. Nome: `Spesa di Casa`. Scadenza: quella che preferisci (quando scade ne crei uno nuovo).
3. *Repository access*: **Only select repositories** → scegli solo `spesa-dati`.
4. *Permissions → Repository permissions → **Contents**: Read and write*.
5. *Generate token* e copia il codice (`github_pat_…`).

> Il token dà accesso **solo** a `spesa-dati`, non al resto del tuo account.

### 4. Configura l'app
1. Apri `https://TUONOME.github.io/spesa-app/` dal telefono.
2. Installala: **iPhone** Safari → Condividi → *Aggiungi a Home*; **Android** Chrome → menu ⋮ → *Installa app*.
3. Nell'app tocca ⚙️ e inserisci `TUONOME/spesa-dati` e il token, poi *Prova connessione* → *Salva*.
4. Crea la tua prima casa con **＋ Nuova casa**.

### 5. Condividi una casa
- Dentro la casa tocca 🔗: compare il QR code.
- Sull'altro telefono: apri l'app → **📷 Unisciti con QR** e inquadra il codice
  (oppure usa direttamente la fotocamera del telefono: il QR è un link che apre l'app e chiede di unirsi).
- In alternativa *Copia link* / *Invia* e mandalo su WhatsApp.

Chi si unisce non deve configurare nulla e non ha bisogno di un account GitHub.

## Importare ricette dai link

Il telefono non può leggere da solo le pagine degli altri siti, quindi lo fa GitHub: l'app scrive una piccola richiesta
nella cartella `richieste/` del repository dei dati, il workflow **Importa ricetta** (file `.github/workflows/importa-ricetta.yml`
e `scripts/importa-ricetta.mjs` nel repository dei dati) apre la pagina, ne legge la ricetta e scrive il risultato in
`houses/<casa>/importate/`, da dove l'app lo prende e lo cancella. Funziona con i siti che pubblicano i dati della ricetta
in forma strutturata (schema.org), cioè quasi tutti i grandi siti di ricette. Ogni importazione usa circa un minuto dei
minuti gratuiti di GitHub Actions per i repository privati (2000 al mese con un account gratuito).

## Domande frequenti

**Come tolgo l'accesso a qualcuno?** Revoca il token su GitHub, creane uno nuovo, inseriscilo in ⚙️ della casa
e condividi di nuovo il QR con chi deve restare.

**Voglio che una casa sia separata dalle altre (es. con persone diverse).** Usa un repository dati e un token
diversi per quella casa (⚙️ dentro la casa → Sincronizzazione GitHub). Chi ha il QR di una casa ha accesso a
tutto il repository di quella casa.

**Il pallino in alto cosa indica?** Verde = sincronizzata, arancione = in corso, rosso = problema
(toccalo per i dettagli), vuoto = casa solo su questo dispositivo.

**Posso usarla senza GitHub?** Sì: le case senza sincronizzazione restano solo sul telefono.

## Provarla sul computer
```
cd spesa-app
python3 -m http.server 8000
```
e apri `http://localhost:8000`. La fotocamera funziona solo su `https` o `localhost`.

## File
| File | Cosa fa |
|---|---|
| `index.html` | pagina dell'app |
| `app.js` | tutta la logica: case, liste, inventario, foto, sincronizzazione GitHub, QR |
| `style.css` | grafica (chiara e scura automatica) |
| `sw.js`, `manifest.webmanifest`, `icons/` | installazione come app e uso offline |
| `ricette.json` | la raccolta di ricette di casa |
| `cat.js`, `img/gattino.png` | il gattino in pixel art e le sue scenette |
| `lib/qrcode.js`, `lib/jsQR.js` | creazione e lettura dei QR code (librerie open source MIT) |
| `lib/zxing.min.js` | lettura dei codici a barre dove il telefono non ha un lettore integrato (ZXing, Apache 2.0) |

## Crediti
Il gattino è disegnato nello stile del pacchetto **Retro Cats Free**; la posa che dorme e il gomitolo vengono da quel
pacchetto (ricolorati). Verifica la licenza del pacchetto e, se la richiede, aggiungi qui il nome dell'autore.
