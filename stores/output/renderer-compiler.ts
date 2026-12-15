import { outputFingerprint, type RendererIdentity } from "@/lib/career/output";
import { Renderer } from "@/tools/compiler-proof/renderer/client.mjs";
import { CAREER_TEMPLATE } from "@/types-and-constants/career";
import type {
  KeepOverflow,
  RendererResume,
} from "@/types-and-constants/renderer";

/** A frozen render request, serialized as the job's source. */
export type RendererJobSource = { input: RendererResume; packs: string[] };

/** Main-thread adapter with the compiler interface the committed preview uses:
 * one renderer (two workers), one job at a time, closed after any failure.
 * @example new RendererCompiler({ initializationTimeoutMs: 120_000, compilationTimeoutMs: 30_000, onState }) */
export class RendererCompiler {
  private renderer: Renderer | null = null;

  constructor(
    private readonly options: {
      initializationTimeoutMs: number;
      compilationTimeoutMs: number;
      onState?: (state: string) => void;
    },
  ) {}

  /** Render one serialized request.
   * @param request The job: `source` is JSON of {@link RendererJobSource}.
   * @returns PDF bytes with the template identity the renderer embeds.
   */
  async compile(request: { source: string; snapshotId: string; locale: string; fingerprint?: string }) {
    const { input, packs } = JSON.parse(request.source) as RendererJobSource;
    if (!this.renderer || this.renderer.closed) {
      this.options.onState?.("initializing");
      const renderer = new Renderer(new URL("/renderer/", location.href));
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        await Promise.race([
          renderer.initialize(),
          new Promise((_, reject) => {
            timer = setTimeout(
              () => reject(new Error("PDF tools took too long to start.")),
              this.options.initializationTimeoutMs,
            );
          }),
        ]);
      } catch (error) {
        renderer.close();
        throw error;
      } finally {
        clearTimeout(timer);
      }
      this.renderer = renderer;
    }
    this.options.onState?.("compiling");
    const fingerprint = await outputFingerprint(input, packs, this.renderer.manifest as RendererIdentity);
    if (request.fingerprint && fingerprint !== request.fingerprint) {
      this.close();
      throw new Error("PDF tools changed. Reload the editor to use the current renderer.");
    }
    const { settings } = input;
    const result = await this.renderer.render(
      {
        resume: input,
        passes:
          settings.pageNumbering !== "hidden" &&
          settings.pageNumberFormat === "page-x-of-y"
            ? 2
            : 1,
      },
      {
        packs: packs as never[],
        timeoutMs: this.options.compilationTimeoutMs,
      },
    );
    const [templateId, templateVersion] = CAREER_TEMPLATE.split("@");
    return {
      bytes: new Uint8Array(result.bytes),
      fingerprint,
      log: result.log,
      keepOverflow: result.keepOverflow as KeepOverflow[],
      snapshotId: request.snapshotId,
      locale: request.locale,
      templateId,
      templateVersion,
    };
  }

  close() {
    this.renderer?.close();
    this.renderer = null;
  }
}
