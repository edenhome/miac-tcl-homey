'use strict';
const fs = require('node:fs/promises');
const sharp = require('sharp');
async function main() {
  const product = await sharp('assets/source/tcl-tac-xal.png').trim().resize(650).toBuffer();
  const room = Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="700"><defs><linearGradient id="w" x2="1" y2="1"><stop stop-color="#f2eee6"/><stop offset="1" stop-color="#c7d9de"/></linearGradient></defs><rect width="1000" height="700" fill="url(#w)"/><path d="M780 0H1000V570H780Z" fill="#d3e7ee"/><path d="M785 0V570M895 0V570M785 260H1000" stroke="#fff" stroke-width="12"/><path d="M0 570H1000V700H0Z" fill="#bda88e"/><rect x="85" y="490" width="540" height="160" rx="28" fill="#687c82"/><rect x="95" y="465" width="255" height="100" rx="20" fill="#7f9498"/><rect x="360" y="465" width="255" height="100" rx="20" fill="#8fa3a3"/><rect x="60" y="535" width="50" height="110" rx="16" fill="#687c82"/><rect x="610" y="535" width="50" height="110" rx="16" fill="#687c82"/><path d="M850 590V395" stroke="#536754" stroke-width="8"/><g fill="#6e8d67"><ellipse cx="820" cy="420" rx="25" ry="60" transform="rotate(-35 820 420)"/><ellipse cx="880" cy="450" rx="25" ry="65" transform="rotate(35 880 450)"/></g><path d="M800 560H900L885 650H815Z" fill="#d9cec0"/></svg>`);
  const image = await sharp(room).composite([{ input: product, top: 110, left: 80 }]).png().toBuffer();
  await fs.mkdir('assets/images', { recursive: true });
  await fs.mkdir('drivers/aircon/assets/images', { recursive: true });
  for (const [name, width, height] of [['small',250,175],['large',500,350],['xlarge',1000,700]]) await sharp(image).resize(width,height).png().toFile(`assets/images/${name}.png`);
  for (const [name,size] of [['small',75],['large',500]]) await sharp(product).resize(size,size,{fit:'contain',background:'#fff'}).flatten({background:'#fff'}).png().toFile(`drivers/aircon/assets/images/${name}.png`);
}
main().catch(error => { console.error(error.message); process.exitCode = 1; });
