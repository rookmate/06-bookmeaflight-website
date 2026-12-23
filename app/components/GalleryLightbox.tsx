"use client"

import { useEffect, useRef, useState } from "react"
import type { GalleryImageData } from "../galleryImages"
import { cloudinaryImageUrl } from "../cloudinary"
import { galleryThumbnailUrl } from "../galleryThumbnails"
import { isSavingData } from "./isSavingData"

const LIGHTBOX_WIDTHS = [640, 828, 1200, 1600, 2400] as const
const controlClassName =
  "pointer-events-auto inline-flex h-11 items-center justify-center rounded-md border border-stone-950/25 bg-stone-100/60 px-4 text-sm font-medium text-stone-950 hover:border-stone-950 hover:bg-stone-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-stone-950"

interface GalleryLightboxProps {
  readonly images: readonly GalleryImageData[]
  readonly index: number
  readonly previewSrc?: string
  readonly onPrevious: () => void
  readonly onNext: () => void
  readonly onClose: () => void
}

function getViewport() {
  const padding = window.innerWidth >= 768 ? 64 : 32
  return {
    width: window.innerWidth - padding,
    // Two 44px control rows, two 16px gaps, and the dialog padding.
    height: Math.max(1, window.innerHeight - padding - 120),
    pixelRatio: window.devicePixelRatio,
  }
}

function displaySize(image: GalleryImageData, viewport: ReturnType<typeof getViewport>) {
  const ratio = image.width / image.height
  const width = Math.min(viewport.width, viewport.height * ratio)
  return { width, height: width / ratio }
}

/** The source widths of a mounted photo. Zero means none. */
interface PhotoDownload {
  /** Loaded and on the page. It stays until a sharper one has loaded. */
  readonly heldWidth: number
  /** Failed, and not requested again until the open photo changes or needs another width. */
  readonly failedWidth: number
}

const NOT_DOWNLOADED: PhotoDownload = { heldWidth: 0, failedWidth: 0 }

export default function GalleryLightbox({
  images,
  index,
  previewSrc,
  onPrevious,
  onNext,
  onClose,
}: GalleryLightboxProps) {
  const dialogRef = useRef<HTMLDialogElement>(null)
  const [viewport, setViewport] = useState(getViewport)
  const [downloads, setDownloads] = useState<ReadonlyMap<string, PhotoDownload>>(() => new Map())
  const count = images.length
  const image = images[index]
  // Neighbours stay mounted, so stepping to one shows the photo it already loaded.
  const nearby = new Set([image, images[(index + 1) % count], images[(index - 1 + count) % count]])

  function downloadOf(photo: GalleryImageData) {
    return downloads.get(photo.src) ?? NOT_DOWNLOADED
  }

  function recordDownload(photo: GalleryImageData, change: Partial<PhotoDownload>) {
    setDownloads((previous) => new Map(previous).set(photo.src, { ...NOT_DOWNLOADED, ...previous.get(photo.src), ...change }))
  }

  /** The width a photo needs now. A smaller window keeps the sharper photo it already has. */
  function wantedWidth(photo: GalleryImageData) {
    const pixels = displaySize(photo, viewport).width * viewport.pixelRatio
    return Math.max(LIGHTBOX_WIDTHS.find((size) => size >= pixels) ?? 2400, downloadOf(photo).heldWidth)
  }

  const openWidth = wantedWidth(image)
  const openRequest = `${image.src} ${openWidth}`
  const [lastRequest, setLastRequest] = useState(openRequest)
  if (lastRequest !== openRequest) {
    setLastRequest(openRequest)
    // Forget photos that left the page, and give earlier failures another try.
    setDownloads((previous) => new Map([...nearby].map((photo) =>
      [photo.src, { ...NOT_DOWNLOADED, ...previous.get(photo.src), failedWidth: 0 }],
    )))
  }

  // Neighbours may download only while the open photo is not using the network.
  const { heldWidth, failedWidth } = downloadOf(image)
  const mayPreload = (heldWidth === openWidth || failedWidth === openWidth) && !isSavingData()

  useEffect(() => {
    const dialog = dialogRef.current
    const root = document.documentElement
    const previousOverflow = root.style.overflow
    const updateViewport = () => setViewport(getViewport())

    root.style.overflow = "hidden"
    dialog?.showModal()
    window.addEventListener("resize", updateViewport)

    return () => {
      root.style.overflow = previousOverflow
      window.removeEventListener("resize", updateViewport)
    }
  }, [])

  return (
    <dialog
      ref={dialogRef}
      aria-label={`Expanded view: ${image.alt}`}
      onClose={onClose}
      onKeyDown={(event) => {
        if (event.altKey || event.ctrlKey || event.metaKey) return
        if (event.key === "Tab") {
          const controls = event.currentTarget.querySelectorAll<HTMLElement>(
            "button, a[href]",
          )
          const first = controls[0]
          const last = controls[controls.length - 1]
          if (event.shiftKey && document.activeElement === first) {
            event.preventDefault()
            last.focus()
          } else if (!event.shiftKey && document.activeElement === last) {
            event.preventDefault()
            first.focus()
          }
          return
        }
        if (event.shiftKey || count < 2) return
        if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
          event.preventDefault()
          if (event.key === "ArrowLeft") onPrevious()
          else onNext()
        }
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dialogRef.current?.close()
      }}
      // The blur is on the dialog, not its ::backdrop, which not every browser paints with a filter.
      className="lightbox-veil fixed inset-0 m-0 h-dvh max-h-none w-screen max-w-none flex-col gap-4 overflow-hidden border-0 p-4 text-stone-950 backdrop:bg-transparent open:flex md:p-8"
    >
      <div className="pointer-events-none flex h-11 shrink-0 items-center justify-between gap-4">
        <p role="status" aria-atomic="true" className="text-sm font-medium text-stone-950">
          Image {index + 1} of {count}
        </p>
        <button
          type="button"
          autoFocus
          aria-label="Close expanded image"
          onClick={() => dialogRef.current?.close()}
          className={controlClassName}
        >
          Close
        </button>
      </div>

      <div className="pointer-events-none flex min-h-0 flex-1 items-center justify-center">
        {[...nearby].map((photo) => (
          <LightboxPhoto
            key={photo.src}
            image={photo}
            active={photo === image}
            previewSrc={photo === image ? previewSrc : undefined}
            size={displaySize(photo, viewport)}
            wantedWidth={photo === image || mayPreload ? wantedWidth(photo) : 0}
            download={downloadOf(photo)}
            onLoad={(width) => recordDownload(photo, { heldWidth: width, failedWidth: 0 })}
            onError={(width) => recordDownload(photo, { failedWidth: width })}
          />
        ))}
      </div>

      <div className="pointer-events-none flex h-11 shrink-0 items-center justify-center gap-3">
        {count > 1 && (
          <>
            <button
              type="button"
              onClick={onPrevious}
              className={controlClassName}
              aria-label="Previous image"
            >
              <span aria-hidden="true" className="mr-2">←</span>
              Previous
            </button>
            <button
              type="button"
              onClick={onNext}
              className={controlClassName}
              aria-label="Next image"
            >
              Next <span aria-hidden="true" className="ml-2">→</span>
            </button>
          </>
        )}
      </div>
    </dialog>
  )
}

interface LightboxPhotoProps {
  readonly image: GalleryImageData
  /** The photo on screen. The others are hidden neighbours. */
  readonly active: boolean
  readonly previewSrc?: string
  readonly size: ReturnType<typeof displaySize>
  /** Zero when this photo may not download now. */
  readonly wantedWidth: number
  readonly download: PhotoDownload
  readonly onLoad: (width: number) => void
  readonly onError: (width: number) => void
}

function LightboxPhoto({ image, active, previewSrc, size, wantedWidth, download, onLoad, onError }: LightboxPhotoProps) {
  const [previewFailed, setPreviewFailed] = useState(false)
  const { heldWidth, failedWidth } = download
  // While a sharper photo downloads, the one already loaded stays on screen.
  const widths = new Set([heldWidth, wantedWidth === failedWidth ? 0 : wantedWidth])
  widths.delete(0)

  return (
    <div
      hidden={!active}
      className="pointer-events-auto relative max-h-full max-w-full"
      style={size}
    >
      {active && !heldWidth && (
        // eslint-disable-next-line @next/next/no-img-element -- Reuse the loaded thumbnail while the display-sized Cloudinary image loads.
        <img
          src={previewSrc ?? galleryThumbnailUrl({ src: image.src, width: 384 })}
          alt=""
          aria-hidden="true"
          onLoad={() => setPreviewFailed(false)}
          onError={() => setPreviewFailed(true)}
          className={`absolute inset-0 h-full w-full object-contain ${previewFailed ? "invisible" : ""}`}
        />
      )}
      {[...widths].map((width) => (
        <picture key={width}>
          {/* Safari already receives JPEG XL from Cloudinary's automatic format, but Chrome gets a much larger WebP. */}
          <source type="image/jxl" srcSet={cloudinaryImageUrl({ src: image.src, width, format: "jxl" })} />
          <source type="image/avif" srcSet={cloudinaryImageUrl({ src: image.src, width, format: "avif" })} />
          {/* The fallback is a source, not the img's src: React sets src before the img joins the picture, and Safari would download both. */}
          <source srcSet={cloudinaryImageUrl({ src: image.src, width })} />
          {/* Original dimensions let the full image start without waiting for a thumbnail. */}
          <img
            alt={image.alt}
            loading="eager"
            // A loaded photo appears together with its frame instead of a moment later.
            decoding="sync"
            fetchPriority={active ? "high" : "low"}
            onLoad={() => onLoad(width)}
            onError={() => onError(width)}
            className={`absolute inset-0 h-full w-full object-contain ${width === heldWidth ? "" : "invisible"}`}
          />
        </picture>
      ))}
      {active && !heldWidth && wantedWidth === failedWidth && (
        <p role="status" className="absolute inset-x-0 bottom-0 bg-stone-950/90 p-3 text-center text-sm text-white">
          {previewFailed ? "Image unavailable." : "Full-size image unavailable."}{" "}
          <a
            href={cloudinaryImageUrl({ src: image.src, width: 2400 })}
            target="_blank"
            rel="noopener noreferrer"
            className="underline underline-offset-4"
          >
            Open image directly
          </a>
        </p>
      )}
    </div>
  )
}
