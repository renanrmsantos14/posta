// Importações com ?url do Vite (o worker do PDF.js): o caminho final do arquivo no build.
declare module "*?url" {
  const url: string;
  export default url;
}
