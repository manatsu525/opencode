import { afterEach, describe, expect, test } from "bun:test"
import { createRequire } from "node:module"
import { createStore } from "solid-js/store"
import { createComponent, render } from "solid-js/web"
import type { ComposerPersistedState } from "@/composer/types"

// Compile the real Solid components with the same babel-preset-solid used by Vite.
const require = createRequire(import.meta.url)
const solid = createRequire(require.resolve("vite-plugin-solid"))
const { transformSync } = solid("@babel/core")

Bun.plugin.clearAll()

Bun.plugin({
  name: "composer-touch-inline-solid",
  setup(build) {
    build.onLoad({ filter: /\.tsx$/ }, async (args) => ({
      contents: transformSync(
        (await Bun.file(args.path).text()).replace(/import\.meta\.glob(?:<[^>]*>)?\([^)]*\)/g, "({})"),
        {
          filename: args.path,
          presets: [solid.resolve("babel-preset-solid"), solid.resolve("@babel/preset-typescript")],
        },
      ).code,
      loader: "js",
    }))
    build.onLoad({ filter: /\.css$/ }, () => ({ contents: "", loader: "js" }))
  },
})

const { ComposerEditor } = await import("@/composer/editor/editor")
const { createComposerEditor } = await import("@/composer/editor/interaction")
const { PlatformProvider } = await import("@/runtime/platform/platform")

let dispose: (() => void) | undefined
const originalMatchMedia = window.matchMedia

function mockTouchMedia(touch: boolean) {
  window.matchMedia = ((query: string) =>
    ({
      matches: touch && query === "(hover: none) and (pointer: coarse)",
      media: query,
      onchange: null,
      addListener() {},
      removeListener() {},
      addEventListener() {},
      removeEventListener() {},
      dispatchEvent: () => false,
    }) as MediaQueryList) as typeof window.matchMedia
}

afterEach(() => {
  dispose?.()
  dispose = undefined
  window.matchMedia = originalMatchMedia
})

describe("ComposerEditor inline controls on touch/iOS", () => {
  test("keeps send and add controls inside the composer card instead of a bottom touch dock", () => {
    mockTouchMedia(true)

    const host = document.createElement("div")
    const dock = document.createElement("div")
    dock.setAttribute("data-slot", "composer-touch-bar-mount")
    document.body.append(host, dock)

    let submitted = 0
    const store = createStore<ComposerPersistedState>({
      prompt: [{ type: "text", content: "hello ios", start: 0, end: 9 }],
      context: { items: [] },
    })

    const stop = render(() => {
      const controller = createComposerEditor({
        store,
        commands: () => [],
        context: () => [],
        searchContextFiles: () => [],
        view: {
          submit: {
            stopping: () => false,
            onSubmit() {
              submitted += 1
            },
            onStop() {},
          },
        },
      })

      return createComponent(PlatformProvider, {
        value: { platform: "web" },
        get children() {
          return createComponent(ComposerEditor, { controller })
        },
      })
    }, host)

    dispose = () => {
      stop()
      host.remove()
      dock.remove()
    }

    // No separate bottom touch dock is mounted anywhere in the document.
    expect(document.querySelector('[data-slot="composer-touch-bar"]')).toBeNull()
    expect(dock.children.length).toBe(0)

    // Inline actions and submit button stay inside the composer card even when unfocused.
    const form = host.querySelector<HTMLFormElement>('[data-component="composer"]')
    expect(form).not.toBeNull()
    expect(form!.querySelector('[data-slot="composer-actions"]')).not.toBeNull()

    const submit = form!.querySelector<HTMLButtonElement>('[data-action="composer-submit"]')
    expect(submit).not.toBeNull()
    expect(submit!.disabled).toBe(false)

    // Touch mousedown preserves focus so iOS doesn't collapse the keyboard before click fires.
    const down = new MouseEvent("mousedown", { bubbles: true, cancelable: true })
    submit!.dispatchEvent(down)
    expect(down.defaultPrevented).toBe(true)

    // Clicking the inline submit button submits the prompt.
    submit!.click()
    expect(submitted).toBe(1)

    // Plain Enter on a touch keyboard still inserts a newline rather than submitting.
    const textbox = form!.querySelector<HTMLElement>('[data-component="composer-editor"]')!
    textbox.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true, cancelable: true }))
    expect(submitted).toBe(1)
  })
})
