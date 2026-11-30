# HTMLDrop

Portal web gratuito para subir y publicar archivos `.html` simples o carpetas completas (HTML + CSS + JS + imágenes) directamente desde el navegador usando **GitHub Pages + GitHub API**.

## Probar en local (Windows)

Como los módulos ES y `fetch` requieren HTTP (no `file://`), haz doble clic en **`iniciar-local.bat`** o ejecuta en PowerShell:

```powershell
powershell -ExecutionPolicy Bypass -File .\serve.ps1
```

Después abre `http://localhost:8080/` en tu navegador.

## Publicar gratis en GitHub Pages (3 pasos)

### 1. Sube esta carpeta a un repositorio público en GitHub
Crea un repositorio nuevo y público en GitHub (por ejemplo `mis-paginas-html`) y sube todo el contenido de esta carpeta:

```powershell
git init
git add .
git commit -m "Inicializar HTMLDrop"
git branch -M main
git remote add origin https://github.com/TU-USUARIO/TU-REPO.git
git push -u origin main
```

### 2. Activa GitHub Pages
1. En tu repositorio de GitHub, entra en **Settings → Pages**.
2. En **Build and deployment → Source**, elige **Deploy from a branch**.
3. Selecciona la rama **`main`** y carpeta **`/ (root)`**, y pulsa **Save**.
4. En ~30-60 segundos tu web estará en `https://TU-USUARIO.github.io/TU-REPO/`.

### 3. Crea tu Fine-Grained Token y desbloquea Admin
1. Entra en [GitHub → Fine-grained personal access tokens](https://github.com/settings/personal-access-tokens/new).
2. Dale un nombre (ej. `HTMLDrop`) y fecha de caducidad.
3. En **Repository access**, marca **Only select repositories** y selecciona **únicamente este repositorio**.
4. En **Repository permissions**, concede:
   - **Contents**: `Read and write` *(obligatorio para publicar y borrar páginas)*
   - **Pages**: `Read` *(opcional, para mostrar en directo cuándo termina de compilar GitHub Pages)*
5. Abre tu web publicada, pulsa **Admin** arriba a la derecha, pega el token y elige un **PIN** corto (o marca *Solo esta sesión*).

## Notas de seguridad
- El token se cifra localmente en `localStorage` con **Web Crypto (`PBKDF2` + `AES-GCM 256-bit`)** usando tu PIN; nunca se guarda en texto plano.
- Las páginas marcadas como **Ocultas** desaparecen de la galería pública de la portada, pero al usar GitHub Pages gratuito el repositorio es público: no subas contraseñas ni información confidencial.
