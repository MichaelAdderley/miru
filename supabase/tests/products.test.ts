import assert from 'node:assert/strict';
import { afterEach, mock, test } from 'node:test';

import { guess } from '../functions/_shared/kinds.ts';
import { findProduct } from '../functions/_shared/products.ts';

const CDN = 'https://cdn.shopify.com/s/';
const variant = (color: string, photo: string | null) => ({ selectedOptions: [{ name: 'Color', value: color }, { name: 'Size', value: 'M' }], image: photo && { url: photo }, price: { amount: '25.0', currencyCode: 'USD' } });
function store(product: object | null) {
  return mock.method(globalThis, 'fetch', async () => Response.json({ data: { product } }));
}
afterEach(() => mock.restoreAll());

test('only listed stores are ever contacted', async () => {
  const calls = store(null);
  for (const [link, code] of [
    ['https://www.nike.com/t/shirt', 'STORE_NOT_SUPPORTED'], ['https://mock.shop.evil.com/products/a', 'STORE_NOT_SUPPORTED'],
    ['https://evil.com/a.mock.shop/products/a', 'STORE_NOT_SUPPORTED'], ['https://a.b.mock.shop/products/a', 'STORE_NOT_SUPPORTED'],
    ['https://169.254.169.254/products/a', 'STORE_NOT_SUPPORTED'], ['http://tees.mock.shop/products/a', 'BAD_LINK'],
    ['https://tees.mock.shop:8080/products/a', 'BAD_LINK'], ['https://me@tees.mock.shop/products/a', 'BAD_LINK'],
    ['https://tees.mock.shop/collections/all', 'BAD_LINK'], ['a shirt', 'BAD_LINK'],
  ]) await assert.rejects(findProduct(link), { code }, link);
  assert.equal(calls.mock.callCount(), 0);
});

test('reads the name, price, colors and photos', async () => {
  const calls = store({
    title: 'Tee', vendor: 'Shop', images: { nodes: [{ url: `${CDN}1.jpg`, altText: null }, { url: 'https://elsewhere.com/2.jpg', altText: 'x' }] },
    variants: { nodes: [variant('Red', `${CDN}r.jpg`), variant('Red', `${CDN}r2.jpg`), variant('Blue', `${CDN}b.jpg`), variant('Grey', null)] },
  });
  assert.deepEqual(await findProduct(' https://tees.liquid.mock.shop/products/tee?variant=1#top '), {
    source_url: 'https://tees.liquid.mock.shop/products/tee', store: 'Shop', title: 'Tee', kind: 'shirt', length: 'full', style: 'sneaker', price: '25.00 USD',
    colors: [{ name: 'Red', photo: `${CDN}r.jpg` }, { name: 'Blue', photo: `${CDN}b.jpg` }], photos: [{ url: `${CDN}1.jpg`, alt: '' }],
  });
  assert.equal(calls.mock.calls[0].arguments[0], 'https://tees.mock.shop/api');
});

test('the name says what an item is, whether pants are cropped, and that vests are not jackets', () => {
  for (const [type, title, kind, length] of [
    ['Straight-Leg Jeans', 'Main Line', 'pants', 'full'], ['Wool-blend dress pants', 'Appointment', 'pants', 'full'],
    ['Capri Leggings', 'Half Turn', 'pants', 'cropped'], ['Cropped Kick-Flares', 'Heel Turn', 'pants', 'cropped'],
    ['', "Men's T-shirt", 'shirt', 'full'], ['Shirt dress', '', 'other', 'full'], ['Denim jacket', 'Jeans Jacket', 'jacket', 'full'], ['Wool overcoat', '', 'jacket', 'full'], ['Flannel overshirt', '', 'jacket', 'full'],
    ['Puffer Vest', '', 'other', 'full'], ['Wool waistcoat', '', 'other', 'full'], ['Sleeveless Trench Coat', '', 'other', 'full'], ['Tuxedo Blazer', '', 'jacket', 'full'], ["Men's Tuxedo", '', 'other', 'full'],
    ['Crewneck Sweatshirt', '', 'other', 'full'], ['Bike Shorts', '', 'other', 'full'], ['Sneakers', '', 'shoes', 'full'],
    ['', 'Trousers with shirt-cotton lining', 'pants', 'full'], ['', 'Souvenir Beam', null, 'full'],
  ] as const) {
    const { style, ...rest } = guess(title, type);
    assert.deepEqual(rest, { kind, length }, `${type} ${title}`);
  }
});

test('the name says what kind of shoe it is', () => {
  for (const [type, title, style] of [
    ['Cupsole low-top sneaker', 'Datum', 'sneaker'], ['Canvas High Tops', '', 'hightop'], ['Oxfords', '', 'laceup'], ['Penny Loafer', 'Library Hour', 'loafer'],
    ['Slip-ons', '', 'loafer'], ['Ballet flats', '', 'flat'], ['Block-heel pumps', 'Main Floor', 'heel'], ['Heels', '', 'heel'], ['Slingback Heel', '', 'heel'],
    ['Zip-Up Ankle Boots', '', 'boot'], ['Chukkas', '', 'boot'], ['Riding Boots', 'Rein Line', 'tallboot'], ['Flip-flops', '', 'slide'], ['Clogs', '', 'slide'], ['Trail sandal', '', 'sandal'],
  ] as const) {
    const found = guess(title, type);
    assert.deepEqual([found.kind, found.style], ['shoes', style], type);
  }
  // Words that shoes share with other things.
  for (const [title, kind] of [['Bootcut jeans', 'pants'], ['Flat-front trousers', 'pants'], ['Boot socks', 'other'], ['Slipper-soft T-shirt', 'shirt'], ['Oxford shirt', 'shirt']] as const) assert.equal(guess(title, '').kind, kind, title);
});

test('colors that share one photo are not offered', async () => {
  store({ title: 'Tee', vendor: 'Shop', images: { nodes: [{ url: `${CDN}1.jpg`, altText: null }] }, variants: { nodes: [variant('Red', `${CDN}1.jpg`), variant('Blue', `${CDN}1.jpg`)] } });
  assert.deepEqual((await findProduct('https://tees.mock.shop/products/tee')).colors, []);
});

test('a missing product is reported', async () => {
  store(null);
  await assert.rejects(findProduct('https://tees.mock.shop/products/gone'), { code: 'PRODUCT_NOT_FOUND' });
});
