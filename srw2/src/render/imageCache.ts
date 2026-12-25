export class ImageCache {
  private images = new Map<string, HTMLImageElement>();
  private ready = new Set<string>();
  private failed = new Set<string>();
  constructor(private redraw: () => void = () => {}, private fallback = `${import.meta.env.BASE_URL}assets/img/undefined.png`) {}
  get(url: string): HTMLImageElement | null {
    let image = this.images.get(url);
    if (!image) {
      image = new Image(); this.images.set(url, image);
      image.onload = () => { this.ready.add(url); this.redraw(); };
      image.onerror = () => {
        this.failed.add(url);
        if (image!.src !== new URL(this.fallback, document.baseURI).href) image!.src = this.fallback;
        else { image!.onerror = null; this.redraw(); }
      };
      image.src = url;
    }
    return this.ready.has(url) && image.naturalWidth > 0 ? image : null;
  }
  isFallback(url: string): boolean { return url.endsWith('/undefined.png') || this.failed.has(url); }
  clear(): void { this.images.clear(); this.ready.clear(); this.failed.clear(); }
}
