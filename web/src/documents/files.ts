// Download and print in the browser. The links are short-lived signed links to the EU bucket.

/** Starts the download of a signed link that already names the file. */
export function startDownload(url: string): void {
  const a = document.createElement('a')
  a.href = url
  a.rel = 'noopener'
  document.body.appendChild(a)
  a.click()
  a.remove()
}

/**
 * Opens the browser's print dialog for a file. The file is fetched and shown in a hidden frame from this page, so
 * the print dialog opens here; if the browser cannot print it that way, it opens in a new tab to print from there.
 */
export async function printFile(url: string): Promise<void> {
  const blob = await (await fetch(url)).blob()
  const local = URL.createObjectURL(blob)
  const frame = document.createElement('iframe')
  frame.style.position = 'fixed'
  frame.style.width = '0'
  frame.style.height = '0'
  frame.style.border = '0'
  frame.src = local
  frame.onload = () => {
    try {
      frame.contentWindow?.focus()
      frame.contentWindow?.print()
    } catch {
      window.open(local, '_blank', 'noopener')
    }
    // Keep the file a while: the print dialog reads it.
    setTimeout(() => {
      frame.remove()
      URL.revokeObjectURL(local)
    }, 60_000)
  }
  document.body.appendChild(frame)
}
