// Side-effect stylesheet imports, such as Panda's generated styled-system/styles.css.
declare module "*.css" {}

// Images: Bun's bundler copies the file into the output and the import is its URL.
declare module "*.svg" {
    const url: string;
    export default url;
}
declare module "*.png" {
    const url: string;
    export default url;
}
