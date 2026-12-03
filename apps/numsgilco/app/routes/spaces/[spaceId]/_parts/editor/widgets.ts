// What live preview draws in place of source: rendered math, images, uploads in progress and
// [[link]] chips. Each widget compares equal to an identical one, so CodeMirror keeps its
// DOM instead of redrawing it on every keystroke.
import { WidgetType } from "@codemirror/view";
import temml from "temml";

export class MathWidget extends WidgetType {
    constructor(
        readonly tex: string,
        readonly display: boolean,
    ) {
        super();
    }

    override eq(other: MathWidget): boolean {
        return other.tex === this.tex && other.display === this.display;
    }

    toDOM(): HTMLElement {
        const element = document.createElement("span");
        element.className = this.display ? "cm-math cm-math-display" : "cm-math";
        try {
            // Temml escapes what it echoes and refuses \href and the like, as on the server.
            element.innerHTML = temml.renderToString(this.tex, { displayMode: this.display });
        } catch {
            element.textContent = this.tex;
            element.classList.add("cm-math-error");
        }
        return element;
    }

    override ignoreEvent(): boolean {
        return false;
    }
}

export class ImageWidget extends WidgetType {
    constructor(
        readonly url: string,
        readonly alt: string,
    ) {
        super();
    }

    override eq(other: ImageWidget): boolean {
        return other.url === this.url && other.alt === this.alt;
    }

    toDOM(): HTMLElement {
        const image = document.createElement("img");
        image.className = "cm-image";
        image.src = this.url;
        image.alt = this.alt;
        return image;
    }

    override ignoreEvent(): boolean {
        return false;
    }
}

/** An image still uploading (uploads.ts puts its placeholder Markdown in the text). */
export class UploadingWidget extends WidgetType {
    constructor(readonly name: string) {
        super();
    }

    override eq(other: UploadingWidget): boolean {
        return other.name === this.name;
    }

    toDOM(): HTMLElement {
        const element = document.createElement("span");
        element.className = "cm-uploading";
        element.textContent = `Uploading ${this.name}…`;
        return element;
    }
}

export class WikilinkWidget extends WidgetType {
    constructor(
        readonly label: string,
        readonly missing: boolean,
    ) {
        super();
    }

    override eq(other: WikilinkWidget): boolean {
        return other.label === this.label && other.missing === this.missing;
    }

    toDOM(): HTMLElement {
        const element = document.createElement("span");
        element.className = this.missing ? "cm-wikilink cm-wikilink-missing" : "cm-wikilink";
        element.textContent = this.label;
        return element;
    }

    override ignoreEvent(): boolean {
        return false;
    }
}
