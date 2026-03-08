# PenguinMod Mod Creator

Un tool web per creare la tua mod di PenguinMod senza toccare il codice sorgente a mano.

## 🚀 Quick Start

```bash
npm install
npm start
# Apri http://localhost:3000
```

## 📦 Struttura

```
penguinmod-mod-creator/
├── server.js          # Backend Express
├── package.json
├── public/
│   └── index.html     # Frontend UI
└── workspace/
    ├── base/          # PenguinMod clonato da GitHub
    └── builds/        # Build temporanee + ZIP
```

## ☁️ Deploy su Railway

1. Crea un account su [railway.app](https://railway.app)
2. Crea un nuovo progetto → "Deploy from GitHub Repo"
3. Pusha questo progetto su GitHub e collegalo
4. Railway rileva automaticamente Node.js e lancia `npm start`
5. Imposta la variabile d'ambiente `PORT` (Railway lo fa in auto)

## ☁️ Deploy su Render

1. Crea un account su [render.com](https://render.com)
2. New → Web Service → Connect repo
3. Build Command: `npm install`
4. Start Command: `node server.js`
5. Environment: Node

## ⚠️ Note Importanti

- Il server richiede `git` installato (Railway/Render ce l'hanno)
- Il primo setup clona ~500MB da GitHub — ci vuole ~1-2 min
- I build vengono cancellati automaticamente dopo 5 minuti
- Per uso personale è sufficiente il piano free di Railway/Render

## 🛠️ Come funziona

1. Il frontend ti permette di configurare la tua mod
2. Clicchi "Build Mod" → il backend:
   - Copia la base di PenguinMod
   - Inietta i tuoi blocchi custom come estensione
   - Abilita le estensioni scelte
   - Applica il branding
   - Crea uno ZIP da scaricare
3. Scarichi lo ZIP, fai `npm install && npm start` e hai la tua mod!
