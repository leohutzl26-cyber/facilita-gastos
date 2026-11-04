'use client';
import { useCallback, useRef, useState } from 'react';
import type { CSSProperties, MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';

/*
 * Visor de imágenes con zoom, giro y desplazamiento, para ver los comprobantes.
 *  - Arrastrar mueve la imagen cuando está ampliada.
 *  - La rueda del mouse y el pellizco con dos dedos acercan hacia el punto que se mira.
 *  - Doble clic (o doble toque) alterna entre vista completa y zoom.
 */

const MIN_ZOOM = 0.75;
const MAX_ZOOM = 5;
const BUTTON_STEP = 1.25;
const WHEEL_STEP = 1.15;
const DOUBLE_CLICK_ZOOM = 2.5;
// Cuánto se puede pasar el borde de la imagen, para que el borde no quede pegado al marco.
const EDGE = 24;

type View = { zoom: number; x: number; y: number; rotate: number };
const INITIAL_VIEW: View = { zoom: 1, x: 0, y: 0, rotate: 0 };

const clamp = (value: number, min: number, max: number) => Math.min(Math.max(value, min), max);

function offsetFromCenter(el: HTMLElement, clientX: number, clientY: number) {
    const rect = el.getBoundingClientRect();
    return { cx: clientX - (rect.left + rect.width / 2), cy: clientY - (rect.top + rect.height / 2) };
}

export function useImageViewer() {
    const [view, setView] = useState<View>(INITIAL_VIEW);
    const [dragging, setDragging] = useState(false);

    const viewportEl = useRef<HTMLDivElement | null>(null);
    const imageRef = useRef<HTMLImageElement>(null);
    const pointers = useRef(new Map<number, { x: number; y: number }>());
    const lastPinchDistance = useRef(0);

    // Evita que la imagen se pierda fuera del marco al arrastrarla.
    const clampView = useCallback((v: View): View => {
        if (v.zoom <= 1) return { ...v, x: 0, y: 0 };
        const viewport = viewportEl.current;
        const image = imageRef.current;
        if (!viewport || !image) return v;
        const sideways = v.rotate % 180 !== 0;
        const width = (sideways ? image.offsetHeight : image.offsetWidth) * v.zoom;
        const height = (sideways ? image.offsetWidth : image.offsetHeight) * v.zoom;
        const maxX = Math.max(0, (width - viewport.clientWidth) / 2) + EDGE;
        const maxY = Math.max(0, (height - viewport.clientHeight) / 2) + EDGE;
        return { ...v, x: clamp(v.x, -maxX, maxX), y: clamp(v.y, -maxY, maxY) };
    }, []);

    // Cambia el zoom dejando fijo el punto (cx, cy), medido desde el centro del marco.
    const zoomView = useCallback((prev: View, target: number, cx = 0, cy = 0): View => {
        const zoom = clamp(target, MIN_ZOOM, MAX_ZOOM);
        const k = zoom / prev.zoom;
        return clampView({ ...prev, zoom, x: cx - (cx - prev.x) * k, y: cy - (cy - prev.y) * k });
    }, [clampView]);

    // ref con función: el marco puede aparecer después de que el componente ya está montado.
    const viewportRef = useCallback((el: HTMLDivElement | null) => {
        viewportEl.current = el;
        if (!el) return;
        // La rueda se registra a mano para poder impedir que desplace la página mientras se hace zoom.
        const onWheel = (e: WheelEvent) => {
            e.preventDefault();
            const { cx, cy } = offsetFromCenter(el, e.clientX, e.clientY);
            setView(prev => zoomView(prev, prev.zoom * (e.deltaY < 0 ? WHEEL_STEP : 1 / WHEEL_STEP), cx, cy));
        };
        el.addEventListener('wheel', onWheel, { passive: false });
        return () => el.removeEventListener('wheel', onWheel);
    }, [zoomView]);

    const onPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        e.currentTarget.setPointerCapture(e.pointerId);
        pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
        if (pointers.current.size === 2) {
            const [a, b] = [...pointers.current.values()];
            lastPinchDistance.current = Math.hypot(a.x - b.x, a.y - b.y);
        }
        setDragging(true);
    };

    const onPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
        const pointer = pointers.current.get(e.pointerId);
        if (!pointer) return;
        const dx = e.clientX - pointer.x;
        const dy = e.clientY - pointer.y;
        pointer.x = e.clientX;
        pointer.y = e.clientY;

        if (pointers.current.size >= 2) {
            const [a, b] = [...pointers.current.values()];
            const distance = Math.hypot(a.x - b.x, a.y - b.y);
            if (lastPinchDistance.current > 0 && distance > 0) {
                const ratio = distance / lastPinchDistance.current;
                const { cx, cy } = offsetFromCenter(e.currentTarget, (a.x + b.x) / 2, (a.y + b.y) / 2);
                setView(prev => zoomView(prev, prev.zoom * ratio, cx, cy));
            }
            lastPinchDistance.current = distance;
            return;
        }

        setView(prev => (prev.zoom > 1 ? clampView({ ...prev, x: prev.x + dx, y: prev.y + dy }) : prev));
    };

    const onPointerEnd = (e: ReactPointerEvent<HTMLDivElement>) => {
        pointers.current.delete(e.pointerId);
        lastPinchDistance.current = 0;
        if (pointers.current.size === 0) setDragging(false);
    };

    const onDoubleClick = (e: ReactMouseEvent<HTMLDivElement>) => {
        const { cx, cy } = offsetFromCenter(e.currentTarget, e.clientX, e.clientY);
        setView(prev => (prev.zoom > 1 ? { ...prev, zoom: 1, x: 0, y: 0 } : zoomView(prev, DOUBLE_CLICK_ZOOM, cx, cy)));
    };

    const viewportStyle: CSSProperties = {
        touchAction: 'none',
        cursor: view.zoom > 1 ? (dragging ? 'grabbing' : 'grab') : 'zoom-in',
    };

    const imageStyle: CSSProperties = {
        transform: `translate(${view.x}px, ${view.y}px) scale(${view.zoom}) rotate(${view.rotate}deg)`,
        transition: dragging ? 'none' : 'transform 0.2s cubic-bezier(0.4, 0, 0.2, 1)',
    };

    return {
        zoom: view.zoom,
        isModified: view.zoom !== 1 || view.rotate !== 0,
        viewportRef,
        imageRef,
        viewportProps: { onPointerDown, onPointerMove, onPointerUp: onPointerEnd, onPointerCancel: onPointerEnd, onDoubleClick, style: viewportStyle },
        imageStyle,
        zoomIn: () => setView(prev => zoomView(prev, prev.zoom * BUTTON_STEP)),
        zoomOut: () => setView(prev => zoomView(prev, prev.zoom / BUTTON_STEP)),
        rotateImage: () => setView(prev => ({ zoom: prev.zoom, x: 0, y: 0, rotate: (prev.rotate + 90) % 360 })),
        reset: () => setView(INITIAL_VIEW),
    };
}
