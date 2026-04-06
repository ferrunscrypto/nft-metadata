import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import HyperExpress from 'hyper-express';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = process.env.LORE_PORT || 5998;
const ADMIN_KEY = process.env.ADMIN_API_KEY || 'dev-admin-key';
const VERTEX_PROJECT = process.env.GOOGLE_CLOUD_PROJECT || '';
const VERTEX_LOCATION = process.env.VERTEX_LOCATION || 'us-central1';

const LORE_DIR = path.join(__dirname, 'lore');
const METADATA_DIR = path.join(LORE_DIR, 'metadata');
const IMAGES_DIR = path.join(LORE_DIR, 'images');
const CHARACTERS_PATH = path.join(LORE_DIR, 'characters.json');

// Ensure directories exist
for (const dir of [METADATA_DIR, IMAGES_DIR]) {
    if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
}

/** @type {Record<string, unknown>} */
let characters = {};
if (fs.existsSync(CHARACTERS_PATH)) {
    characters = JSON.parse(fs.readFileSync(CHARACTERS_PATH, 'utf8'));
}

const BASE_STYLE_PROMPT = `2D digital cartoon illustration in high-quality comic book art style with clean dark outlines and smooth cel-shaded coloring.

CHARACTER (MANDATORY — must appear in EVERY image):
A stocky (NOT obese, just slightly thick) grey tabby cat with light grey fur, darker grey tabby stripes, big bright green eyes, pink nose, and a friendly smug smile. He has a defined torso and shoulders — think "sturdy" not "blob." He wears a dark grey/black hoodie over a grey t-shirt and has green-tinted tactical goggles pushed up on his forehead. He stands upright like a person but is clearly a cartoon cat. Proportions similar to a short muscular guy, NOT a round ball shape. This is the EXACT same cat character in every single page — consistent design.

STYLE: Cartoon illustration similar to mobile game art. Thick black outlines, smooth cel-shading, vibrant saturated colors. Dark navy/purple cyberpunk city backgrounds with neon signs in green, purple, cyan, and pink. Night time always. The look is fun and colorful, NOT dark or gritty.

ABSOLUTELY NO humans. ALL characters are cartoon cats. NO photorealistic rendering. NO 3D. NO anime.

No text, no watermarks, no signatures, no logos, no borders, no frames, no green outlines, no corner icons, no UI overlay elements. Clean full-bleed illustration. Aspect ratio 3:4 portrait.`;

const NEGATIVE_PROMPT = `photorealistic, 3D render, photograph, low quality, blurry, text, watermark, signature, logo, human characters, daylight, anime`;

const STORY_SYSTEM_PROMPT = `You are the narrator of Cyber Heist, a fun cyberpunk comic about CATS who are hackers, brawlers, and sneaky agents stealing CHIP tokens from corporate vaults on Bitcoin L1.

IMPORTANT RULES:
- The main character is a chubby grey tabby cat (the "Common Operative"). He's sarcastic, a bit lazy, but surprisingly good at hacking.
- ALL characters are CATS. No humans. Different cat breeds for different characters.
- Keep the tone LIGHT, FUN, and INFORMAL. Think Ocean's Eleven meets Garfield. Heist comedy, not dark thriller.
- Use short punchy sentences. Humor is welcome. The cat makes snarky comments.
- Each page should be easy to follow — a kid should understand the plot.
- End each page with a fun cliffhanger or punchline.

Setting: Neon-lit cyberpunk city at night. The cats hack vaults, dodge security bots, and earn CHIP tokens. It's a game — they love it.

Locations: Safehouse (messy underground den with screens everywhere), The Grid (massive server room with blue lights), MotoSwap Core (high-security vault deep underground)

You must respond with ONLY a valid JSON object (no markdown, no code fences):
{"title": "short fun title 3-6 words", "description": "story text 2-3 short paragraphs ~100 words, informal and fun", "artPrompt": "detailed visual scene description featuring the grey tabby cat operative, comic book cartoon style"}`;

const app = new HyperExpress.Server();

// CORS
app.use((req, res, next) => {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, OPTIONS');
    res.header('Access-Control-Allow-Headers', '*');
    res.header('Access-Control-Max-Age', '86400');

    if (req.method === 'OPTIONS') {
        return res.status(204).end();
    }
    next();
});

/**
 * Middleware: check admin API key
 * @param {import('hyper-express').Request} req
 * @param {import('hyper-express').Response} res
 */
function requireAdmin(req, res) {
    const key = req.headers['x-admin-key'];
    if (key !== ADMIN_KEY) {
        res.status(403).json({ error: 'Forbidden: invalid admin key' });
        return false;
    }
    return true;
}

/**
 * Read all page metadata files sorted by page number
 * @returns {Array<Record<string, unknown>>}
 */
function getAllPages() {
    const files = fs.readdirSync(METADATA_DIR).filter(f => f.endsWith('.json'));
    const pages = files.map(f => {
        const data = JSON.parse(fs.readFileSync(path.join(METADATA_DIR, f), 'utf8'));
        return data;
    });
    pages.sort((a, b) => (a.pageNumber || 0) - (b.pageNumber || 0));
    return pages;
}

// === READ ENDPOINTS (public) ===

/** List all lore pages (summary view) */
app.get('/lore/pages', (_req, res) => {
    const pages = getAllPages();
    const summary = pages.map(p => ({
        id: p.pageNumber,
        title: p.name || p.title || `Page ${p.pageNumber}`,
        image: p.image || '',
        pageNumber: p.pageNumber,
        generationMethod: p.generationMethod || 'unknown',
    }));
    res.status(200).json(summary);
});

/** Single page metadata (ERC-721 format, used as tokenURI target) */
app.get('/lore/:id', (req, res) => {
    const id = req.path_parameters.id;
    const filePath = path.join(METADATA_DIR, `page-${id}.json`);

    if (!fs.existsSync(filePath)) {
        return res.status(404).json({ error: 'Page not found', id });
    }

    const data = JSON.parse(fs.readFileSync(filePath, 'utf8'));
    res.status(200).json(data);
});

/** Serve lore images */
app.get('/lore/images/:filename', (req, res) => {
    const filename = req.path_parameters.filename;
    const filePath = path.join(IMAGES_DIR, filename);

    if (!fs.existsSync(filePath)) {
        return res.status(404).json({ error: 'Image not found' });
    }

    const ext = path.extname(filename).toLowerCase();
    const mimeTypes = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp' };
    res.header('Content-Type', mimeTypes[ext] || 'application/octet-stream');
    res.header('Cache-Control', 'public, max-age=31536000');
    res.send(fs.readFileSync(filePath));
});

// === WRITE ENDPOINTS (admin only) ===

/** Upload an image for a lore page */
app.post('/lore/upload', async (req, res) => {
    if (!requireAdmin(req, res)) return;

    try {
        const body = await req.buffer();
        const pageNumber = req.headers['x-page-number'];
        if (!pageNumber) {
            return res.status(400).json({ error: 'Missing X-Page-Number header' });
        }

        const filename = `page-${pageNumber}.png`;
        const filePath = path.join(IMAGES_DIR, filename);
        fs.writeFileSync(filePath, body);

        const imageUrl = `${req.headers['x-base-url'] || `http://localhost:${PORT}`}/lore/images/${filename}`;
        res.status(200).json({ imageUrl, filename });
    } catch (err) {
        res.status(500).json({ error: 'Upload failed', details: String(err) });
    }
});

/** Save/update metadata for a page */
app.put('/lore/:id', async (req, res) => {
    if (!requireAdmin(req, res)) return;

    try {
        const id = req.path_parameters.id;
        const body = await req.json();

        const metadata = {
            name: body.name || body.title || `Cyber Heist Lore — Page ${id}`,
            description: body.description || '',
            image: body.image || '',
            pageNumber: parseInt(id),
            generationMethod: body.generationMethod || 'manual',
            attributes: [
                { trait_type: 'Page Number', value: parseInt(id) },
                { trait_type: 'Collection', value: 'Cyber Heist Lore' },
                { trait_type: 'Generation Method', value: body.generationMethod || 'manual' },
            ],
        };

        const filePath = path.join(METADATA_DIR, `page-${id}.json`);
        fs.writeFileSync(filePath, JSON.stringify(metadata, null, 2));

        res.status(200).json(metadata);
    } catch (err) {
        res.status(500).json({ error: 'Save failed', details: String(err) });
    }
});

// === AI GENERATION ENDPOINTS (admin only) ===

/**
 * Generate story text + art for a new page
 * Body: { direction: string }
 * Returns: { title, description, artPrompt, imageUrl }
 */
app.post('/lore/generate', async (req, res) => {
    if (!requireAdmin(req, res)) return;

    try {
        const body = await req.json();
        const direction = body.direction;
        if (!direction) {
            return res.status(400).json({ error: 'Missing direction field' });
        }

        // Get existing pages for continuity
        const existingPages = getAllPages();
        const context = existingPages.map(p =>
            `Page ${p.pageNumber} "${p.name}": ${(p.description || '').substring(0, 200)}`
        ).join('\n');

        // Step 1: Generate story with Gemini
        const storyResult = await generateStory(direction, context);
        if (!storyResult) {
            return res.status(500).json({ error: 'Story generation failed — check Vertex AI credentials' });
        }

        // Step 2: Generate art with Imagen
        const nextPageNum = existingPages.length + 1;
        const imageUrl = await generateArt(storyResult.artPrompt, nextPageNum);

        res.status(200).json({
            title: storyResult.title,
            description: storyResult.description,
            artPrompt: storyResult.artPrompt,
            imageUrl: imageUrl || '',
            pageNumber: nextPageNum,
        });
    } catch (err) {
        console.error('Generation error:', err);
        res.status(500).json({ error: 'Generation failed', details: String(err) });
    }
});

/**
 * Regenerate art only (keep existing story text)
 * Body: { artPrompt: string, pageNumber: number }
 * Returns: { imageUrl }
 */
app.post('/lore/generate-art', async (req, res) => {
    if (!requireAdmin(req, res)) return;

    try {
        const body = await req.json();
        const artPrompt = body.artPrompt;
        const pageNumber = body.pageNumber;
        if (!artPrompt || !pageNumber) {
            return res.status(400).json({ error: 'Missing artPrompt or pageNumber' });
        }

        const imageUrl = await generateArt(artPrompt, pageNumber);
        res.status(200).json({ imageUrl: imageUrl || '' });
    } catch (err) {
        res.status(500).json({ error: 'Art generation failed', details: String(err) });
    }
});

// === Google GenAI Integration (same as catpound scripts) ===

import { GoogleGenAI } from '@google/genai';

const REFERENCES_DIR = path.join(LORE_DIR, 'references');

/** @type {GoogleGenAI | null} */
let ai = null;
/** @type {Array<{mimeType: string, data: string}> | null} */
let referenceImages = null;

function getAI() {
    if (ai) return ai;
    const apiKey = process.env.GOOGLE_API_KEY || '';
    if (apiKey) {
        // Use standard Gemini API key (Google AI Studio)
        ai = new GoogleGenAI({ apiKey });
    } else if (VERTEX_PROJECT) {
        // Use Vertex AI (Google Cloud project)
        ai = new GoogleGenAI({
            vertexai: true,
            project: VERTEX_PROJECT,
            location: VERTEX_LOCATION,
        });
    } else {
        return null;
    }
    return ai;
}

/** Load ALL reference images as base64 (once) */
function getReferenceImages() {
    if (referenceImages) return referenceImages;
    referenceImages = [];
    if (fs.existsSync(REFERENCES_DIR)) {
        const files = fs.readdirSync(REFERENCES_DIR).filter(f => f.endsWith('.png'));
        for (const file of files) {
            const data = fs.readFileSync(path.join(REFERENCES_DIR, file)).toString('base64');
            referenceImages.push({ mimeType: 'image/png', data });
        }
        console.log(`Loaded ${referenceImages.length} reference images`);
    }
    return referenceImages;
}

/**
 * Generate story text using Gemini 2.5 Flash
 * @param {string} direction - Brief story direction from admin
 * @param {string} context - Previous page summaries
 * @returns {Promise<{title: string, description: string, artPrompt: string} | null>}
 */
async function generateStory(direction, context) {
    if (!getAI()) {
        console.warn('No AI configured — returning placeholder story');
        return {
            title: `Page: ${direction.substring(0, 30)}`,
            description: `[AI story placeholder] Direction: ${direction}\n\nIn the neon-lit depths of the underground, the operative prepared for what would be the most dangerous mission yet. The quantum vault's defenses were unlike anything encountered before — adaptive AI sentinels that learned from every failed breach attempt.\n\nBut the operative had an edge. A stolen encryption key, traded for three months' worth of CHIP tokens on the dark market.`,
            artPrompt: `Cyberpunk operative standing before a massive quantum vault door, neon green and orange lights reflecting off their visor, dark atmospheric scene. ${direction}`,
        };
    }

    try {
        const genai = getAI();
        const prompt = context
            ? `${STORY_SYSTEM_PROMPT}\n\nPrevious pages:\n${context}\n\nDirection for next page: ${direction}`
            : `${STORY_SYSTEM_PROMPT}\n\nThis is the FIRST page of the comic. Direction: ${direction}`;

        const result = await genai.models.generateContent({
            model: 'gemini-2.5-flash',
            contents: prompt,
        });

        const text = result.candidates?.[0]?.content?.parts?.[0]?.text || '';
        // Strip markdown code fences if present
        const cleaned = text.replace(/```json\s*/g, '').replace(/```\s*/g, '').trim();
        return JSON.parse(cleaned);
    } catch (err) {
        console.error('Gemini generation error:', err);
        return null;
    }
}

/**
 * Generate comic art using Gemini 2.5 Flash Image (same as catpound scripts)
 * @param {string} artPrompt - Scene description
 * @param {number} pageNumber - Page number for filename
 * @returns {Promise<string>} Image URL
 */
async function generateArt(artPrompt, pageNumber) {
    if (!getAI()) {
        console.warn('No AI configured — skipping image generation');
        return '';
    }

    try {
        const genai = getAI();
        const fullPrompt = `Generate a comic panel image for this scene. The main character MUST look EXACTLY like the grey tabby cat in the reference images — same cat face, same goggles, same hoodie, same art style. Copy the CHARACTER design precisely. But do NOT copy any borders, frames, green outlines, corner icons, or UI elements from the reference images. The output should be a clean full-bleed illustration with NO border and NO overlay icons.

${BASE_STYLE_PROMPT}

Scene: ${artPrompt}`;

        const refs = getReferenceImages();
        const contents = refs.length > 0
            ? [
                ...refs.map(ref => ({ inlineData: ref })),
                { text: fullPrompt },
            ]
            : fullPrompt;

        const response = await genai.models.generateContent({
            model: 'gemini-2.5-flash-image',
            contents,
            config: { responseModalities: ['IMAGE', 'TEXT'] },
        });

        const parts = response.candidates?.[0]?.content?.parts;
        const imgPart = parts?.find(p => p.inlineData?.mimeType?.startsWith('image/'));
        if (!imgPart?.inlineData?.data) {
            console.error('No image returned from Gemini');
            return '';
        }

        const imageBytes = Buffer.from(imgPart.inlineData.data, 'base64');
        const filename = `page-${pageNumber}.png`;
        const filePath = path.join(IMAGES_DIR, filename);
        fs.writeFileSync(filePath, imageBytes);

        console.log(`Generated art: ${Math.round(imageBytes.length / 1024)}KB → ${filename}`);
        return `http://localhost:${PORT}/lore/images/${filename}?t=${Date.now()}`;
    } catch (err) {
        console.error('Image generation error:', err);
        return '';
    }
}

// Health check
app.get('/health', (_req, res) => {
    const pages = getAllPages();
    res.status(200).json({
        status: 'healthy',
        totalPages: pages.length,
        vertexConfigured: !!VERTEX_PROJECT,
    });
});

// Start server
app.listen(PORT).then(() => {
    console.log(`Lore server listening on port ${PORT}`);
    const apiKey = process.env.GOOGLE_API_KEY || '';
    console.log(`AI: ${apiKey ? 'Gemini API key configured' : VERTEX_PROJECT ? 'Vertex AI configured' : 'NOT configured (dev mode — placeholder responses)'}`);
    console.log(`Admin key: ${ADMIN_KEY === 'dev-admin-key' ? 'using default dev key' : 'custom key set'}`);
});
