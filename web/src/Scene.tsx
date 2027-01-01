import { useFrame, type ThreeEvent } from '@react-three/fiber'
import { useRef } from 'react'
import * as THREE from 'three'
import { Cat } from './cat/Cat'
import { Lab } from './rooms/Lab'
import { calm, dispatch, getWorld, ME, useWorld } from './store'
import { laboratory as room } from './world/rooms'

const TILT = 0.24

/** Fixed in front, like a dollhouse. It never turns; on narrow screens it follows your cat sideways. */
function Camera({ close }: { close: boolean }) {
  const view = useRef<{ x: number; y: number; wide: number } | null>(null)
  useFrame(({ camera, size }, delta) => {
    const cam = camera as THREE.PerspectiveCamera, me = getWorld().cats[ME], aspect = size.width / size.height
    const full = room.right - room.left + 0.1
    let wide = close ? Math.min(3.6, Math.max(2.1, aspect * 2.7)) : Math.min(full, Math.max(2.9, aspect * 5.6))
    // Leave room under the cat for the buttons
    wide = Math.max(wide, aspect * (close ? 3.1 : 3.9))
    const slack = Math.max(0, (full - wide) / 2), x = Math.max(-slack, Math.min(slack, me?.x ?? 0))
    const goal = { x, y: close ? 0.32 : aspect < 0.8 ? 1.1 : size.height < 480 ? 0.6 : 0.82, wide }, k = calm || !view.current ? 1 : 1 - Math.exp(-Math.min(0.1, delta) * 3.5)
    const v = view.current ??= { ...goal }
    for (const key of ['x', 'y', 'wide'] as const) v[key] += (goal[key] - v[key]) * k
    const far = v.wide / aspect / 2 / Math.tan(cam.fov * Math.PI / 360), z = close ? (me?.z ?? 0) : 0.2
    cam.position.set(v.x, v.y + far * Math.sin(TILT), z + far * Math.cos(TILT))
    cam.lookAt(v.x, v.y, z)
  })
  return null
}

/** Where your cat is heading */
function Marker() {
  const ring = useRef<THREE.Mesh>(null)
  useFrame(({ clock }) => {
    const end = getWorld().cats[ME]?.path.at(-1), r = ring.current!
    r.visible = !!end
    if (end) { r.position.set(end.x, 0.012, end.z); r.scale.setScalar(calm ? 1 : 1 + 0.08 * Math.sin(clock.elapsedTime * 7)) }
  })
  return <mesh ref={ring} rotation-x={-Math.PI / 2} visible={false}>
    <ringGeometry args={[0.13, 0.18, 28]} /><meshBasicMaterial color="#2f8350" transparent opacity={0.85} />
  </mesh>
}

export function Scene({ inside }: { inside: boolean }) {
  const cats = useWorld(w => Object.keys(w.cats).join()).split(',').filter(Boolean)
  useFrame((_, delta) => dispatch({ type: 'tick', dt: Math.min(0.1, delta), jump: calm }))
  const walk = (e: ThreeEvent<MouseEvent>) => {
    if (inside && e.delta < 8) dispatch({ type: 'walkTo', id: ME, to: { x: e.point.x, z: e.point.z } })
  }
  const cursor = (c: string) => () => { document.body.style.cursor = inside ? c : '' }
  return <>
    <Camera close={!inside} />
    <Lab />
    {cats.map(id => <Cat key={id} id={id} />)}
    <Marker />
    {/* Invisible shapes that take the taps */}
    <mesh visible={false} rotation-x={-Math.PI / 2} position={[0, 0, (room.back + room.front) / 2 + 0.5]} onClick={walk}>
      <planeGeometry args={[room.right - room.left, room.front - room.back + 1]} /><meshBasicMaterial />
    </mesh>
    {room.spots.map(({ id, tap }) =>
      <mesh key={id} visible={false} position={[tap.x, tap.y, tap.z]} onPointerOver={cursor('pointer')} onPointerOut={cursor('')}
        onClick={e => { e.stopPropagation(); if (inside && e.delta < 8) dispatch({ type: 'use', id: ME, spot: id }) }}>
        <boxGeometry args={[tap.width, tap.height, tap.depth]} /><meshBasicMaterial />
      </mesh>)}
  </>
}
