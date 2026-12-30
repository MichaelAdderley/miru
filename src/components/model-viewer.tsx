import { Canvas, useFrame, type RootState } from '@react-three/fiber/native';
import { Component, useEffect, useMemo, useRef, useState, type PropsWithChildren, type RefObject } from 'react';
import { ActivityIndicator, StyleSheet, View, type GestureResponderEvent } from 'react-native';
import { Box3, BufferAttribute, BufferGeometry, Mesh, MeshLambertMaterial, type Group, type MeshStandardMaterial, type PerspectiveCamera } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

import { Button } from '@/components/button';
import { Text } from '@/components/text';
import { inside, type Room } from '@/lib/inside';
import { assemble, type Worn } from '@/lib/layers';
import { stand, type Fit } from '@/lib/stand';
import { colors } from '@/theme';

/** What a jacket goes over. */
const UNDER = ['body', 'shirt', 'pants'];
type Layer = { slot: string; path: string };
/** `covered` is how much of the bottom, in points, is hidden behind something else. `feet` looks at the shoes instead of the whole body. */
type Props = Worn & { body: string; layers: Layer[]; label: string; covered: number; feet: boolean };
type Pieces = Map<string, Mesh>;
/** `clear` is the share of the height that isn't covered. */
type Pose = { turn: number; zoom: number; clear: number; feet: boolean };
const STEP = Math.PI / 4;
const FOV = 28;
// Metres that must fit at zoom 1: head to toe, and hand to hand. Wider bodies get more room.
const TALL = 2.15;
const WIDE = 1.55;
// The same, looking at the shoes.
const FEET = { tall: 0.62, wide: 0.62, middle: 0.22 };
// The iOS Simulator draws 3D without graphics hardware, which is very slow at full size. There, draw at half size.
let software = false;

const loader = new GLTFLoader();

/** The named pieces in a 3D file, such as body and shirt. */
async function read(path: string): Promise<Pieces> {
  const { scene } = await loader.loadAsync(path);
  // Skin and cloth are matte, so the cheapest lighting looks the same as the file's own.
  const pieces: Pieces = new Map();
  scene.traverse((item) => {
    if (!(item instanceof Mesh)) return;
    pieces.set(item.name, item);
    const { map, color, side, vertexColors } = item.material as MeshStandardMaterial;
    item.material = new MeshLambertMaterial({ map, color, side, vertexColors });
  });
  return pieces;
}

function discard(pieces: Pieces) {
  for (const item of pieces.values()) {
    const material = item.material as MeshLambertMaterial;
    item.geometry.dispose();
    material.map?.dispose();
    material.dispose();
  }
}

type Shown = { slot: string; pieces: Pieces }[];

/** Opens the body and its layers. The old look stays until every new piece is ready, so nothing flickers. */
function useFiles(body: string, layers: Layer[]) {
  const [shown, setShown] = useState<Shown | null>(null);
  const [error, setError] = useState<unknown>(null);
  const files = useRef(new Map<string, Promise<Pieces>>());
  const wanted = JSON.stringify([body, 'body', ...layers.flatMap((layer) => [layer.path, layer.slot])]);

  useEffect(() => {
    let current = true;
    const list = JSON.parse(wanted) as string[];
    const paths = list.filter((_, i) => i % 2 === 0);
    const slots = list.filter((_, i) => i % 2 === 1);
    const cache = files.current;
    Promise.all(paths.map((path) => {
      if (!cache.has(path)) cache.set(path, read(path));
      return cache.get(path)!;
    })).then((opened) => {
      if (!current) return;
      setShown(opened.map((pieces, i) => ({ slot: slots[i], pieces })));
      for (const [path, file] of cache) {
        if (paths.includes(path)) continue;
        cache.delete(path);
        // Later, because the old pieces are still on screen until the next drawing.
        file.then((old) => setTimeout(() => discard(old), 1000), () => {});
      }
    }, (problem) => current && setError(problem));
    return () => {
      current = false;
    };
  }, [wanted]);
  if (error) throw error;
  return shown;
}

/** The same shape with room made for a jacket over it. The artwork and lighting stay as they are. */
const pressed = (from: BufferGeometry, room: Room, open: boolean) => reshaped(from, inside(shapeOf(from), room, open));

const shapeOf = (geometry: BufferGeometry) => ({ position: geometry.attributes.position.array, index: geometry.index!.array });

function reshaped(from: BufferGeometry, shape: { position: Float32Array; index: Uint32Array }) {
  const made = new BufferGeometry();
  for (const [name, attribute] of Object.entries(from.attributes)) made.setAttribute(name, attribute);
  made.setAttribute('position', new BufferAttribute(shape.position, 3));
  made.setIndex(new BufferAttribute(shape.index, 1));
  return made;
}

function useLook(files: Shown, { tucked, open, standard }: Worn) {
  const look = useMemo(() => {
    const jacket = files.find((file) => file.slot === 'jacket')?.pieces.get('jacket-closed');
    const pieces = assemble(files, { tucked, open, standard }).map(({ slot, shape, cloth }) => ({ slot, geometry: shape.geometry, material: cloth.material, notes: shape.userData }));
    const made: BufferGeometry[] = [];
    const change = (piece: (typeof pieces)[number], geometry: BufferGeometry) => {
      made.push(geometry);
      piece.geometry = geometry;
    };
    if (jacket) for (const piece of pieces) if (UNDER.includes(piece.slot)) change(piece, pressed(piece.geometry, jacket.userData as Room, open));
    const shoes = pieces.find(({ slot }) => slot === 'shoes');
    if (shoes) {
      const placed = stand(Object.fromEntries(pieces.map(({ slot, geometry }) => [slot, shapeOf(geometry)])), shoes.notes as Fit);
      for (const piece of pieces) change(piece, reshaped(piece.geometry, placed[piece.slot]));
    }
    return { pieces, made };
  }, [files, tucked, open, standard]);
  useEffect(() => () => look.made.forEach((geometry) => geometry.dispose()), [look]);
  return look.pieces;
}

function Model({ files, pose, onShown, ...worn }: Worn & { files: Shown; pose: RefObject<Pose>; onShown: () => void }) {
  const pieces = useLook(files, worn);
  const wide = useMemo(() => {
    const { min, max } = new Box3().setFromObject(files[0].pieces.get('body')!);
    return Math.max(WIDE, 1.14 * (max.x - min.x));
  }, [files]);
  const group = useRef<Group>(null);
  const frames = useRef(0);
  useFrame(({ camera, gl, size, invalidate }) => {
    // expo-gl draws on its own thread. Reading the error state waits for the last frame, so frames can't pile up.
    gl.getContext().getError();
    const { turn, zoom, clear, feet } = pose.current;
    const visible = size.height * clear;
    if (group.current) group.current.rotation.y = turn;
    // Zooming in also moves up towards the shirt.
    const height = feet ? FEET.middle : 0.93 + Math.min(zoom - 1, 0.8) * 0.4;
    const distance = Math.max(feet ? FEET.tall : TALL, ((feet ? FEET.wide : wide) * visible) / size.width) / (2 * Math.tan((FOV * Math.PI) / 360));
    camera.position.set(0, height, distance / zoom);
    camera.lookAt(0, height, 0);
    // Aims at the part that isn't covered. Resizing the drawing itself would leave it blank until the next touch.
    (camera as PerspectiveCamera).setViewOffset(size.width, visible, 0, 0, size.width, size.height);
    // The second frame only starts once the first has been drawn, so that is when there's something to see.
    frames.current += 1;
    if (frames.current === 1) invalidate();
    if (frames.current === 2) onShown();
  });
  return (
    // Files can be shown again after a change, so Fiber mustn't clear them away. discard() does that.
    <group ref={group} dispose={null}>
      {pieces.map(({ slot, geometry, material }) => <mesh key={slot} geometry={geometry} material={material} />)}
    </group>
  );
}

/**
 * The older viewer, drawn by three.js. It only runs with EXPO_PUBLIC_VIEWER=three, and goes once modules/miru-viewer works on an iPhone.
 *
 * Shows the person's body with clothes on, each from its own file on the phone. Drag to turn, pinch to zoom. Only draws while something changes.
 */
export function ModelViewer(props: Props) {
  const [attempt, setAttempt] = useState(0);
  return (
    <Failsafe key={`${props.body}:${attempt}`} onRetry={() => setAttempt(attempt + 1)}>
      <Stage {...props} />
    </Failsafe>
  );
}

function Stage({ body, layers, label, covered, feet, ...worn }: Props) {
  const files = useFiles(body, layers);
  const [shown, setShown] = useState(false);
  const root = useRef<RootState | null>(null);
  const pose = useRef<Pose>({ turn: 0, zoom: 1, clear: 1, feet: false });
  const [tall, setTall] = useState(0);
  useEffect(() => {
    if (tall) pose.current.clear = Math.max(0.2, 1 - covered / tall);
    root.current?.invalidate();
  }, [covered, tall]);
  useEffect(() => {
    const now = pose.current;
    if (now.feet === feet) return;
    // Shoes show best from the side and a little closer. Going back, the body faces the front again.
    Object.assign(now, { feet, zoom: 1, turn: feet ? Math.PI / 5 : 0 });
    root.current?.invalidate();
  }, [feet]);
  const last = useRef({ x: 0, spread: 0 });
  const [half, setHalf] = useState(software);
  const created = (state: RootState) => {
    root.current = state;
    const context = state.gl.getContext();
    software = /software/i.test(String(context.getParameter(context.RENDERER)));
    setHalf(software);
  };

  const turn = (by: number) => {
    pose.current.turn += by;
    root.current?.invalidate();
  };
  const touch = (event: GestureResponderEvent) => {
    const [a, b] = event.nativeEvent.touches;
    return a ? { x: a.pageX, spread: b ? Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) : 0 } : null;
  };
  const move = (event: GestureResponderEvent) => {
    const now = touch(event);
    if (!now) return;
    const before = last.current;
    if (now.spread && before.spread) {
      pose.current.zoom = Math.min(2.6, Math.max(1, (pose.current.zoom * now.spread) / before.spread));
      root.current?.invalidate();
    } else if (!now.spread && !before.spread) turn((now.x - before.x) * 0.01);
    last.current = now;
  };

  return (
    <View
      style={styles.stage}
      onLayout={(event) => setTall(event.nativeEvent.layout.height)}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityHint="Swipe up or down to turn"
      accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
      onAccessibilityAction={(event) => turn(event.nativeEvent.actionName === 'increment' ? STEP : -STEP)}
      // Capture, because Fiber's canvas otherwise claims the touch first.
      onStartShouldSetResponderCapture={() => true}
      onResponderTerminationRequest={() => false}
      onResponderGrant={(event) => {
        last.current = touch(event) ?? last.current;
      }}
      onResponderMove={move}>
      {files ? (
        <Canvas key={String(half)} style={half ? styles.half : undefined} flat frameloop="demand" camera={{ fov: FOV }} onCreated={created}>
          {/* Adds up to about full brightness, so a shirt keeps the color it has in its photo. */}
          <hemisphereLight args={['#ffffff', '#cfc6bf', 2.4]} />
          <directionalLight position={[1, 2.4, 2]} intensity={1.5} />
          <Model files={files} {...worn} pose={pose} onShown={() => setShown(true)} />
        </Canvas>
      ) : null}
      {shown ? null : <ActivityIndicator style={StyleSheet.absoluteFill} color={colors.accent} />}
    </View>
  );
}

class Failsafe extends Component<PropsWithChildren<{ onRetry: () => void }>, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch(error: unknown) {
    if (__DEV__) console.warn('The three.js viewer failed:', error);
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <View style={[styles.stage, styles.failed]}>
        <Text style={styles.center}>We couldn&apos;t open this in 3D.</Text>
        <Button kind="outlined" label="Try again" onPress={this.props.onRetry} />
      </View>
    );
  }
}

const styles = StyleSheet.create({
  stage: { flex: 1, backgroundColor: colors.surface },
  half: { flex: 0, width: '50%', height: '50%', transform: [{ scale: 2 }], transformOrigin: 'top left' },
  failed: { justifyContent: 'center', padding: 24, gap: 16 },
  center: { textAlign: 'center' },
});
