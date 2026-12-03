import { Suspense, use } from "react";
import ProductDetailView from "@/components/ProductDetailView";

export const instant = false;

export const metadata = {
  title: "Product Details | Madhu Creations",
  description: "Product details, purchases history, and short codes",
};

interface PageProps {
  params: Promise<{ id: string }>;
}

function ProductDetailContent({ params }: PageProps) {
  const { id } = use(params);
  return <ProductDetailView productDocId={id} />;
}

export default function ProductDetailPage({ params }: PageProps) {
  return (
    <Suspense
      fallback={
        <div className="flex h-screen items-center justify-center bg-white text-xs text-zinc-500 font-mono">
          Loading Product Details...
        </div>
      }
    >
      <ProductDetailContent params={params} />
    </Suspense>
  );
}
