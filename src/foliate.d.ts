declare module "foliate-js/epub.js" {
  export type Toc = { label: string; href: string | null; subitems?: Toc[] };
  export class EPUB {
    constructor(loader: {
      loadText(name: string): Promise<string | null>;
      loadBlob(name: string): Promise<Blob | null>;
      getSize(name: string): number;
    });
    init(): Promise<this>;
    metadata: Record<string, unknown>;
    sections: { id: string; size: number; mediaOverlay: unknown }[];
    resources: { manifest: { href: string; mediaType: string }[] };
    rendition: { layout?: string };
    toc?: Toc[];
    transformTarget: EventTarget;
    getCover(): Promise<Blob | null>;
    destroy(): void;
  }
}
declare module "foliate-js/view.js" {
  export class View extends HTMLElement {
    renderer: HTMLElement & {
      setStyles(css: string): void;
      getContents(): { doc: Document; index: number }[];
      atStart: boolean;
      atEnd: boolean;
      start: number;
      end: number;
      viewSize: number;
    };
    open(book: import("foliate-js/epub.js").EPUB): Promise<void>;
    init(options: { lastLocation?: string }): Promise<void>;
    goTo(target: string | number): Promise<void>;
    prev(): Promise<void>;
    next(): Promise<void>;
    close(): void;
    getCFI(index: number, range: Range): string;
    addAnnotation(mark: { value: string }): Promise<unknown>;
    deleteAnnotation(mark: { value: string }): Promise<unknown>;
  }
}
declare module "foliate-js/overlayer.js" {
  export class Overlayer {
    static highlight: unknown;
    static underline: unknown;
    static strikethrough: unknown;
  }
}
