import { guess, type Kind, type Length, type Style } from './kinds.ts';

/** Turns a product link into the item's name, kind, colors and photos. Only stores listed here are ever contacted. */
export type Product = {
  source_url: string;
  store: string;
  title: string;
  kind: Kind | null;
  length: Length;
  style: Style;
  price: string;
  colors: { name: string; photo: string }[];
  photos: { url: string; alt: string }[];
};

/** A problem the person can act on. The code picks the message in the app. */
export class LinkProblem extends Error {
  code: 'BAD_LINK' | 'STORE_NOT_SUPPORTED' | 'PRODUCT_NOT_FOUND';
  constructor(code: LinkProblem['code']) {
    super(code);
    this.code = code;
  }
}

// Shopify's public sample stores. Real stores wait until their rules on 3D use and saved photos are settled.
const SAMPLE_STORE = /^([a-z0-9-]+)(\.liquid)?\.mock\.shop$/;
const PHOTO_HOST = 'https://cdn.shopify.com/';
const QUERY = `query($handle:String!){product(handle:$handle){title vendor productType
  images(first:10){nodes{url altText}}
  variants(first:100){nodes{selectedOptions{name value} image{url} price{amount currencyCode}}}}}`;

type SampleProduct = {
  title: string;
  vendor: string;
  productType: string | null;
  images: { nodes: { url: string; altText: string | null }[] };
  variants: { nodes: { selectedOptions: { name: string; value: string }[]; image: { url: string } | null; price: { amount: string; currencyCode: string } }[] };
};

export async function findProduct(link: string): Promise<Product> {
  let url: URL;
  try {
    url = new URL(link.trim());
  } catch {
    throw new LinkProblem('BAD_LINK');
  }
  if (url.protocol !== 'https:' || url.port || url.username) throw new LinkProblem('BAD_LINK');
  const shop = url.hostname.match(SAMPLE_STORE)?.[1];
  if (!shop) throw new LinkProblem('STORE_NOT_SUPPORTED');
  const handle = url.pathname.match(/\/products\/([\w-]+)/)?.[1];
  if (!handle) throw new LinkProblem('BAD_LINK');

  const response = await fetch(`https://${shop}.mock.shop/api`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ query: QUERY, variables: { handle } }),
    signal: AbortSignal.timeout(15_000),
  });
  if (!response.ok) throw new Error(`Store replied ${response.status}`);
  const product = ((await response.json()) as { data?: { product: SampleProduct | null } }).data?.product;
  const photos = (product?.images.nodes ?? []).filter((photo) => photo.url.startsWith(PHOTO_HOST)).map((photo) => ({ url: photo.url, alt: photo.altText ?? '' }));
  if (!product || !photos.length) throw new LinkProblem('PRODUCT_NOT_FOUND');

  const colors = new Map<string, string>();
  for (const variant of product.variants.nodes) {
    const color = variant.selectedOptions.find((option) => /^colou?r$/i.test(option.name))?.value;
    if (color && variant.image?.url.startsWith(PHOTO_HOST) && !colors.has(color)) colors.set(color, variant.image.url);
  }
  // Colors sharing one photo can't be told apart, so offering them would show the wrong one.
  const shared = [...colors.values()];
  const price = product.variants.nodes[0]?.price;
  return {
    source_url: `https://${url.hostname}/products/${handle}`,
    store: product.vendor,
    title: product.title,
    ...guess(product.title, product.productType ?? ''),
    price: price ? `${Number(price.amount).toFixed(2)} ${price.currencyCode}` : '',
    colors: [...colors].filter(([, photo]) => shared.filter((other) => other === photo).length === 1).map(([name, photo]) => ({ name, photo })),
    photos,
  };
}
