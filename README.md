# Manhwa & Comic Translator Studio

A 100% static, zero-build, cross-platform website (all files in the main folder) that runs on GitHub Pages, Android, iOS, Windows, macOS, and Linux.

## How to Host on GitHub Pages (1 Minute)
1. Upload **all files** from this folder directly into the **main (root)** folder of your GitHub repository.
2. In your GitHub repo, go to **Settings → Pages**.
3. Under **Build and deployment → Source**, choose **Deploy from a branch**, select **`main`** and **`/ (root)`**, and click **Save**.
4. Open `https://<your-username>.github.io/<repo-name>/` — it works immediately with no build step needed!

## Features
- **Upload Images**: Upload single or multiple comic/manhwa images (records original dimensions & file size).
- **Detect Text (No SFX)**: Detects Dialogue, Narration, and Thinking with exact position, font size, and colors while filtering out SFX (plus manual Add / Remove / Resize).
- **Download Prompt + Text**: Exports `.txt` or `.json` with all text IDs (`[P1_B1]`) and a Modern Hindi AI translation prompt.
- **Image Blend**: Upload clean/text-hidden image(s) and feather-blend text areas onto original artwork.
- **Upload Translated & Size-Matched Download**: Matches translated lines back to original positions/sizes/colors and compresses output to stay at or under the original file size.
