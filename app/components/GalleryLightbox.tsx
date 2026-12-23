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
  // Photos that finished downloading or failed, so the network is free for their neighbours.
  const [settled, setSettled] = useState<ReadonlySet<string>>(() => new Set())
  const count = images.length
  const image = images[index]
  const preloadNeighbours = settled.has(image.src) && !isSavingData()
  // Neighbours stay mounted, so stepping to one shows the photo it already loaded.
  const nearby = new Set([image, images[(index + 1) % count], images[(index - 1 + count) % count]])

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
            preload={preloadNeighbours}
            previewSrc={photo === image ? previewSrc : undefined}
            viewport={viewport}
            onSettled={() => setSettled((previous) => new Set(previous).add(photo.src))}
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
  readonly preload: boolean
  readonly previewSrc?: string
  readonly viewport: ReturnType<typeof getViewport>
  readonly onSettled: () => void
}

function LightboxPhoto({ image, active, preload, previewSrc, viewport, onSettled }: LightboxPhotoProps) {
  const [previewFailed, setPreviewFailed] = useState(false)
  const [loadedWidth, setLoadedWidth] = useState(0)
  const [failedWidth, setFailedWidth] = useState(0)
  const [wasActive, setWasActive] = useState(active)
  if (active !== wasActive) {
    setWasActive(active)
    // Arriving at a photo that failed earlier, perhaps only as a preload, tries it again.
    if (active) {
      setPreviewFailed(false)
      setFailedWidth(0)
    }
  }

  const ratio = image.width / image.height
  const width = Math.min(viewport.width, viewport.height * ratio)
  const neededWidth =
    LIGHTBOX_WIDTHS.find((size) => size >= width * viewport.pixelRatio) ?? 2400
  // A smaller window keeps the sharper photo it already has.
  const sourceWidth = Math.max(neededWidth, loadedWidth)
  const isLoaded = loadedWidth === sourceWidth
  const hasFailed = failedWidth === sourceWidth
  const isRequested = active || (!hasFailed && (preload || loadedWidth > 0))

  return (
    <div
      hidden={!active}
      className="pointer-events-auto relative max-h-full max-w-full"
      style={{ width, height: width / ratio }}
    >
      {active && !isLoaded && (
        // eslint-disable-next-line @next/next/no-img-element -- Reuse the loaded thumbnail while the display-sized Cloudinary image loads.
        <img
          src={previewSrc ?? galleryThumbnailUrl({ src: image.src, width: 384 })}
          alt=""
          aria-hidden="true"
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
            onLoad={() => {
              setLoadedWidth(sourceWidth)
              onSettled()
            }}
            onError={() => {
              setFailedWidth(sourceWidth)
              onSettled()
            }}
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
