// Phase 0 only: a bare viewer to test real 3D output and frame rate on a phone.
import { Canvas, useFrame, useLoader } from '@react-three/fiber/native';
import { Suspense, useRef, useState } from 'react';
import { type GestureResponderEvent, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import type { Group } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const MODELS = {
  Graphic: require('./app-models/large-graphic.glb'),
  Text: require('./app-models/large-text.glb'),
  Stripes: require('./app-models/stripes.glb'),
  Black: require('./app-models/plain-black.glb'),
  'Small body': require('./app-models/small-body.glb'),
  'Large body': require('./app-models/large-body.glb'),
};
type Name = keyof typeof MODELS;
type View3D = { turn: number; zoom: number; dragging: boolean };

function Model({ name, viewRef, onFps }: { name: Name; viewRef: React.RefObject<View3D>; onFps: (fps: number) => void }) {
  const gltf = useLoader(GLTFLoader, MODELS[name] as unknown as string);
  const group = useRef<Group>(null);
  const count = useRef({ frames: 0, time: 0 });

  useFrame(({ camera, gl }, delta) => {
    // expo-gl draws on its own thread. Reading the error state waits for the last
    // frame to finish, so frames can't pile up and the count below is real.
    gl.getContext().getError();
    const v = viewRef.current;
    if (!v.dragging) v.turn += Math.min(delta, 0.1) * 0.4;
    if (group.current) group.current.rotation.y = v.turn;
    const height = 0.9 + Math.min(v.zoom - 1, 1) * 0.32;
    camera.position.set(0, height, 5.2 / v.zoom);
    camera.lookAt(0, height, 0);
    const c = count.current;
    c.frames += 1;
    c.time += delta;
    if (c.time >= 1) {
      onFps(c.frames / c.time);
      count.current = { frames: 0, time: 0 };
    }
  });

  return (
    <group ref={group}>
      <primitive object={gltf.scene} />
    </group>
  );
}

export default function Viewer() {
  const [name, setName] = useState<Name>('Graphic');
  const [fps, setFps] = useState<number | null>(null);
  const viewRef = useRef<View3D>({ turn: 0, zoom: 1, dragging: false });

  const last = useRef({ x: 0, spread: 0 });

  const move = (event: GestureResponderEvent) => {
    const [a, b] = event.nativeEvent.touches;
    if (!a) return;
    const spread = b ? Math.hypot(a.pageX - b.pageX, a.pageY - b.pageY) : 0;
    if (spread && last.current.spread) {
      viewRef.current.zoom = Math.min(2.6, Math.max(1, (viewRef.current.zoom * spread) / last.current.spread));
    } else if (!spread && !last.current.spread) {
      viewRef.current.turn += (a.pageX - last.current.x) * 0.01;
    }
    last.current = { x: a.pageX, spread };
  };
  const release = () => {
    viewRef.current.dragging = false;
  };

  return (
    <View style={styles.screen}>
      <View
        style={styles.stage}
        accessible
        accessibilityLabel={`3D body wearing the ${name} shirt`}
        // Capture, because Fiber's canvas otherwise claims the touch first.
        onStartShouldSetResponderCapture={() => true}
        onResponderGrant={(event) => {
          last.current = { x: event.nativeEvent.pageX, spread: 0 };
          viewRef.current.dragging = true;
        }}
        onResponderMove={move}
        onResponderRelease={release}
        onResponderTerminate={release}
      >
        <Canvas camera={{ fov: 28, position: [0, 0.9, 5.2] }}>
          <hemisphereLight args={['#ffffff', '#cfc6bf', 2.2]} />
          <directionalLight position={[1, 2.4, 2]} intensity={1.8} />
          <Suspense fallback={null}>
            <Model name={name} viewRef={viewRef} onFps={setFps} />
          </Suspense>
        </Canvas>
      </View>
      <Text style={styles.caption}>{fps === null ? 'Loading' : `${fps < 10 ? fps.toFixed(1) : Math.round(fps)} frames per second`}</Text>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.row} contentContainerStyle={styles.rowContent}>
        {(Object.keys(MODELS) as Name[]).map((item) => (
          <Pressable
            key={item}
            accessibilityRole="button"
            accessibilityState={{ selected: item === name }}
            onPress={() => setName(item)}
            style={[styles.chip, item === name && styles.chipOn]}
          >
            <Text style={[styles.chipText, item === name && styles.chipTextOn]}>{item}</Text>
          </Pressable>
        ))}
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: '#FFFFFF', paddingBottom: 40 },
  stage: { flex: 1, backgroundColor: '#F6F4F3' },
  caption: { textAlign: 'center', color: '#6B6562', fontSize: 13, paddingVertical: 12, fontVariant: ['tabular-nums'] },
  row: { flexGrow: 0 },
  rowContent: { paddingHorizontal: 24, gap: 8 },
  chip: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16, borderRadius: 8, borderWidth: 1, borderColor: '#94857D' },
  chipOn: { backgroundColor: '#86665A', borderColor: '#86665A' },
  chipText: { color: '#5A5553', fontSize: 15 },
  chipTextOn: { color: '#FFFFFF' },
});
