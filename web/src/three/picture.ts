// A texture drawn with canvas calls, for signs, boards and screens in the models
import { useThree } from '@react-three/fiber'
import { useEffect, useMemo } from 'react'
import * as THREE from 'three'

export type Draw = (g: CanvasRenderingContext2D, width: number, height: number) => void

export function usePicture(draw: Draw, width: number, height: number): THREE.MeshBasicMaterial {
  const sharp = useThree(s => s.gl.capabilities.getMaxAnisotropy())
  const material = useMemo(() => {
    const map = new THREE.CanvasTexture(Object.assign(document.createElement('canvas'), { width, height }))
    map.colorSpace = THREE.SRGBColorSpace
    map.flipY = false
    map.anisotropy = sharp
    return new THREE.MeshBasicMaterial({ map })
  }, [width, height, sharp])
  useEffect(() => {
    let on = true
    const paint = () => {
      if (!on) return
      const map = material.map as THREE.CanvasTexture<HTMLCanvasElement>, g = map.image.getContext('2d')!
      g.save(); g.clearRect(0, 0, width, height); draw(g, width, height); g.restore()
      map.needsUpdate = true
    }
    paint()
    // Once more when the fonts are in
    Promise.all([document.fonts.load('40px Chango'), document.fonts.load('800 40px Nunito')]).then(paint, () => {})
    return () => { on = false }
  }, [draw, material, width, height])
  useEffect(() => () => { material.map?.dispose(); material.dispose() }, [material])
  return material
}
