'use strict';
const fs = require('node:fs/promises');
const sharp = require('sharp');

async function main() {
  const svg = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="700" viewBox="0 0 1000 700">
    <rect width="1000" height="700" fill="#0D2630"/><circle cx="500" cy="310" r="195" fill="#167A91"/>
    <g fill="none" stroke="#FFF" stroke-width="14" stroke-linecap="round" stroke-linejoin="round">
      <rect x="350" y="220" width="300" height="130" rx="24"/><path d="M380 315h240m-38-55h25M425 390v65m75-65v95m75-95v65M405 435l20 20 20-20m35 30 20 20 20-20m35-30 20 20 20-20"/>
    </g><text x="500" y="590" text-anchor="middle" fill="#FFF" font-family="sans-serif" font-size="48">MIAC TCL Home</text>
  </svg>`);
  await fs.mkdir('assets/images', { recursive: true });
  await fs.mkdir('drivers/aircon/assets/images', { recursive: true });
  for (const [name, width, height] of [['small', 250, 175], ['large', 500, 350], ['xlarge', 1000, 700]]) {
    await sharp(svg).resize(width, height).png().toFile(`assets/images/${name}.png`);
  }
  await sharp(svg).resize(75, 75, { fit: 'cover' }).png().toFile('drivers/aircon/assets/images/small.png');
  await sharp(svg).resize(500, 500, { fit: 'contain', background: '#0D2630' }).png().toFile('drivers/aircon/assets/images/large.png');
  await fs.copyFile('assets/icon.svg', 'drivers/aircon/assets/icon.svg');
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
