import type { Metadata } from "next";
import { fetchProduct, fetchProducts } from "@/lib/api";
import { Product } from "@/types";
import { ProductDetailsClient } from "@/components/product/ProductDetailsClient";

export const revalidate = 30;

// Dynamic segments are rendered on demand unless they are declared here. An
// empty list keeps the build fast and lets each product page become an ISR
// entry on its first visit (30s freshness) instead of re-rendering on every
// request. Admin edits still invalidate it through revalidatePath/revalidateTag.
export function generateStaticParams() {
  return [];
}

export async function generateMetadata({
  params,
}: {
  params: Promise<{ slug: string }>;
}): Promise<Metadata> {
  const { slug } = await params;
  const res = await fetchProduct(slug);
  const product: Product | null = res?.product || null;

  if (!product) {
    return {
      title: "Product Not Found | GAXIN MART",
    };
  }

  return {
    title: `${product.name} | GAXIN MART`,
    description:
      product.description?.slice(0, 160) ||
      `${product.name} — ৳${product.sellPrice} মাত্র! সারা বাংলাদেশে ক্যাশ অন ডেলিভারি।`,
    openGraph: {
      title: product.name,
      description: product.description?.slice(0, 160),
      images: product.images?.[0] ? [{ url: product.images[0] }] : [],
    },
  };
}

export default async function ProductDetailPage({
  params,
}: {
  params: Promise<{ slug: string }>;
}) {
  const { slug } = await params;
  const res = await fetchProduct(slug);
  const product: Product | null = res?.product || null;

  let relatedProducts: Product[] = [];
  if (product?.category) {
    const relRes = await fetchProducts({
      category: product.category,
      sort: "latest",
      limit: 8,
    });
    if (Array.isArray(relRes?.products)) {
      relatedProducts = relRes.products
        .filter((p: Product) => p._id !== product._id)
        .slice(0, 4);
    }
  }

  return (
    <ProductDetailsClient
      slug={slug}
      initialProduct={product}
      initialRelatedProducts={relatedProducts}
    />
  );
}
