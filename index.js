const fs = require('fs').promises;
const path = require('path');
const { createWorker } = require('tesseract.js');
const pdf2pic = require('pdf2pic');
const pdfParse = require('pdf-parse');
const sharp = require('sharp');
const { ensureDir } = require('fs-extra');

// Configuration
const INPUT_DIR = './input';
const OUTPUT_DIR = './renamed';
const SUPPORTED_EXT = ['.png', '.jpg', '.jpeg', '.pdf', '.bmp'];

async function processFiles() {
  try {
    // Ensure directories exist
    await ensureDir(INPUT_DIR);
    await ensureDir(OUTPUT_DIR);

    const files = await fs.readdir(INPUT_DIR);

    for (const file of files) {
      const filePath = path.join(INPUT_DIR, file);
      const ext = path.extname(file).toLowerCase();

      if (!SUPPORTED_EXT.includes(ext)) {
        console.log(`Skipping unsupported file: ${file}`);
        continue;
      }

      try {
        console.log(`Processing: ${file}`);
        const text = await extractText(filePath, ext);

        if (!text) {
          console.log('  ⚠️ No text found. Skipping.');
          continue;
        }

        const newName = sanitizeFilename(text) + ext;
        await renameFile(filePath, newName);
        console.log(`  ✅ Renamed to: ${newName}`);
      } catch (error) {
        console.error(`  ❌ Error processing ${file}: ${error.message}`);
      }
    }
  } catch (error) {
    console.error(`Directory error: ${error.message}`);
  }
}

async function extractText(filePath, ext) {
  if (ext === '.pdf') {
    return await extractTextFromPDF(filePath);
  }
  return await extractTextFromImage(filePath);
}

async function extractTextFromImage(imagePath) {
  const worker = await createWorker('eng');
  const { data: { text } } = await worker.recognize(imagePath);
  await worker.terminate();
  return text;
}

async function extractTextFromPDF(pdfPath) {
  // Try direct text extraction first
  const pdfData = await fs.readFile(pdfPath);
  const pdfText = await pdfParse(pdfData).then(data => data.text);

  if (pdfText.trim().length > 20) {
    return pdfText;
  }

  // Fallback to OCR for scanned PDFs
  console.log('  ⚠️ PDF contains images - using OCR fallback');
  const outputPath = path.join(OUTPUT_DIR, 'temp');
  await ensureDir(outputPath);

  const convert = pdf2pic.fromPath(pdfPath, {
    density: 200,
    saveFilename: 'temp_page',
    savePath: outputPath,
    format: 'png',
    width: 1500,
    height: 2000
  });

  const page = await convert(1, true);
  const text = await extractTextFromImage(page.path);
  await fs.unlink(page.path); // Cleanup temp image
  return text;
}

function sanitizeFilename(text) {
  // Extract first meaningful line
  const firstLine = text.trim().split('\n')
    .find(line => line.trim().length > 3) || 'ocr_document';

  // Clean and shorten filename
  return firstLine
    .replace(/[^a-z0-9 \-_]/gi, '') // Remove special chars
    .replace(/\s+/g, ' ')            // Collapse whitespace
    .trim()
    .substring(0, 50);               // Limit length
}

async function renameFile(originalPath, newName) {
  const outputPath = path.join(OUTPUT_DIR, newName);

  // Handle duplicate names
  let counter = 1;
  let finalPath = outputPath;
  while (await fileExists(finalPath)) {
    const { name, ext } = path.parse(newName);
    finalPath = path.join(OUTPUT_DIR, `${name}_${counter}${ext}`);
    counter++;
  }

  await fs.copyFile(originalPath, finalPath);
}

async function fileExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

// Start processing
processFiles();
