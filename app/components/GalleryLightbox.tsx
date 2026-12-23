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

/** How the latest request for a photo ended. A new request replaces it, so success and failure cannot both hold. */
interface PhotoDownload {
  readonly outcome: "loaded" | "failed"
  readonly sourceWidth: number
}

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

  function loadedWidth(photo: GalleryImageData) {
    const download = downloads.get(photo.src)
    return download?.outcome === "loaded" ? download.sourceWidth : 0
  }

  /** The width a photo needs now. A smaller window keeps the sharper photo it already has. */
  function wantedWidth(photo: GalleryImageData) {
    const pixels = displaySize(photo, viewport).width * viewport.pixelRatio
    return Math.max(LIGHTBOX_WIDTHS.find((size) => size >= pixels) ?? 2400, loadedWidth(photo))
  }

  const openWidth = wantedWidth(image)
  const openRequest = `${image.src} ${openWidth}`
  const [lastRequest, setLastRequest] = useState(openRequest)
  if (lastRequest !== openRequest) {
    setLastRequest(openRequest)
    // Forget photos that left the page. The open photo is requested again, so an earlier failure no longer counts.
    setDownloads((previous) => new Map([...previous].filter(([src, { outcome }]) =>
      src === image.src ? outcome === "loaded" : [...nearby].some((photo) => photo.src === src),
    )))
  }

  // Neighbours may download only while the open photo is not using the network.
  const mayPreload = downloads.get(image.src)?.sourceWidth === openWidth && !isSavingData()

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
        {[...nearby].map((photo) => {
          // A hidden photo that may not download stays at the width it already has.
          const sourceWidth = photo === image || mayPreload ? wantedWidth(photo) : loadedWidth(photo)
          const download = downloads.get(photo.src)
          return (
            <LightboxPhoto
              key={photo.src}
              image={photo}
              active={photo === image}
              previewSrc={photo === image ? previewSrc : undefined}
              size={displaySize(photo, viewport)}
              sourceWidth={sourceWidth}
              outcome={download?.sourceWidth === sourceWidth ? download.outcome : undefined}
              onOutcome={(outcome) => setDownloads((previous) => new Map(previous).set(photo.src, { outcome, sourceWidth }))}
            />
          )
        })}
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
  /** Zero requests nothing. */
  readonly sourceWidth: number
  /** Undefined until the request for this width ends. */
  readonly outcome?: PhotoDownload["outcome"]
  readonly onOutcome: (outcome: PhotoDownload["outcome"]) => void
}

function LightboxPhoto({ image, active, previewSrc, size, sourceWidth, outcome, onOutcome }: LightboxPhotoProps) {
  const [previewFailed, setPreviewFailed] = useState(false)
  const isLoaded = outcome === "loaded"
  const hasFailed = outcome === "failed"
  // A failed neighbour is removed, so opening it starts a new request.
  const isRequested = active || (sourceWidth > 0 && !hasFailed)

  return (
    <div
      hidden={!active}
      className="pointer-events-auto relative max-h-full max-w-full"
      style={size}
    >
      {active && !isLoaded && (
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
      {isRequested && (
        <picture>
          {/* Safari already receives JPEG XL from Cloudinary's automatic format, but Chrome gets a much larger WebP. */}
          <source type="image/jxl" srcSet={cloudinaryImageUrl({ src: image.src, width: sourceWidth, format: "jxl" })} />
          <source type="image/avif" srcSet={cloudinaryImageUrl({ src: image.src, width: sourceWidth, format: "avif" })} />
          {/* The fallback is a source, not the img's src: React sets src before the img joins the picture, and Safari would download both. */}
          <source srcSet={cloudinaryImageUrl({ src: image.src, width: sourceWidth })} />
          {/* Original dimensions let the full image start without waiting for a thumbnail. */}
          <img
            alt={image.alt}
            loading="eager"
            // A preloaded photo appears together with its frame instead of a moment later.
            decoding="sync"
            fetchPriority={active ? "high" : "low"}
            onLoad={() => onOutcome("loaded")}
            onError={() => onOutcome("failed")}
            className={`absolute inset-0 h-full w-full object-contain ${isLoaded ? "" : "invisible"}`}
          />
        </picture>
      )}
      {active && hasFailed && (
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
