import FolderPhotos from "@/app/components/gallery/FolderPhotos";

export const metadata = {
  title: "Galeria",
};

export default function GalleryPage() {
  return (
    <FolderPhotos
      slug="wszystkie"
      title="Galeria"
      subtitle="Wszystkie zdjęcia dodane przez gości"
      showBackLink={false}
    />
  );
}
