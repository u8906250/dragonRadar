/**
 * 3D 裡會動的水（往哪裡流在 water.ts）：水面上淡淡的光紋、流動的水痕、岸邊一點白，都在顯示卡上照時間算，形狀不變。
 * 遠的（紋路比像素還小）慢慢變回一整片，不會閃
 */
import * as THREE from 'three';

/** 現在幾秒（每一格畫面更新；兩小時繞回 0，數字太大顯示卡會算不準） */
const now = { value: 0 };
export const setWaterTime = (ms: number): void => void (now.value = (ms / 1000) % 7200);

const NOISE = `
uniform float uWater;
float wHash( vec2 p ) { p = fract( p * vec2( 0.1031, 0.1030 ) ); p += dot( p, p.yx + 33.33 ); return fract( ( p.x + p.y ) * p.x ); }
float wNoise( vec2 p ) {
  vec2 i = floor( p ), f = fract( p );
  f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( wHash( i ), wHash( i + vec2( 1.0, 0.0 ) ), f.x ), mix( wHash( i + vec2( 0.0, 1.0 ) ), wHash( i + vec2( 1.0, 1.0 ) ), f.x ), f.y );
}
float wClear( vec2 q ) { vec2 w = fwidth( q ); return 1.0 - smoothstep( 0.25, 0.9, max( w.x, w.y ) ); }
// 靜靜的水：細細的光紋慢慢晃（x 深淺、y 變亮多少）
vec2 wStill( vec2 q ) {
  float a = wNoise( q + uWater * vec2( 0.21, 0.13 ) );
  float b = wNoise( q * 1.6 + vec2( 5.2, 1.3 ) - uWater * vec2( 0.16, 0.24 ) );
  return vec2( ( a - 0.5 ) * 0.16, 0.17 * ( 1.0 - smoothstep( 0.0, 0.16, abs( a + b - 1.0 ) ) ) ) * wClear( q * 1.6 );
}
// 風吹過的大水面：扁扁的小波紋，一片一片淡淡的亮、暗
vec2 wWind( vec2 q ) {
  vec2 p = vec2( q.x * 0.8 - q.y * 0.6, ( q.x * 0.6 + q.y * 0.8 ) * 2.6 );
  vec2 r = vec2( q.x * 0.95 + q.y * 0.3, ( q.y * 0.95 - q.x * 0.3 ) * 2.3 ) * 1.7;
  float n = 0.5 * ( wNoise( p + uWater * vec2( 0.12, 0.45 ) ) + wNoise( r + vec2( 3.1, 8.7 ) + uWater * vec2( -0.15, 0.6 ) ) );
  return vec2( ( n - 0.5 ) * 0.3, 0.13 * smoothstep( 0.58, 0.86, n ) ) * wClear( r );
}`;
const paint = (body: string): string => `#include <color_fragment>
{
  vec2 w;
  ${body}
  diffuseColor.rgb = mix( diffuseColor.rgb * ( 1.0 + w.x ), vec3( 1.0 ), clamp( w.y, 0.0, 0.8 ) );
}`;

/** 作品裡的水：照每一點的 aFlow（water.ts 的 Flow） */
export function flowingWater(m: THREE.MeshLambertMaterial): void {
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWater = now;
    sh.vertexShader = `attribute vec4 aFlow;\nvarying vec4 vFlow;\nvarying vec2 vStill;\n${sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vFlow = aFlow;\n  vStill = transformed.xz;')}`;
    sh.fragmentShader = `varying vec4 vFlow;\nvarying vec2 vStill;\n${NOISE}\n${sh.fragmentShader.replace(
      '#include <color_fragment>',
      paint(`if ( vFlow.w < 0.5 ) w = wStill( vStill * 1.3 );
  else if ( vFlow.w < 1.5 ) {
    // 小溪：順著水流拉長的水痕（兩層不一樣快），岸邊一點白
    vec2 q = vec2( ( vFlow.x - uWater * 0.62 ) * 1.1, vFlow.y * 4.5 );
    vec2 r = vec2( ( vFlow.x - uWater * 0.95 ) * 2.0 + 9.1, vFlow.y * 8.0 + 3.7 );
    float n = wNoise( q ) * 0.6 + wNoise( r ) * 0.4;
    float edge = abs( vFlow.y ) - vFlow.z + ( wNoise( vec2( ( vFlow.x - uWater * 0.5 ) * 2.4, sign( vFlow.y ) * 4.0 ) ) - 0.5 ) * 0.2;
    w = vec2( ( wNoise( q * 0.5 ) - 0.5 ) * 0.22, 0.34 * smoothstep( 0.56, 0.8, n ) + 0.3 * smoothstep( -0.2, 0.0, edge ) ) * wClear( r );
  } else {
    // 往下掉的：一條一條快快的，底下濺起白白的水花
    vec2 q = vec2( ( vFlow.x - uWater * 1.9 ) * 0.9, vFlow.y * 5.0 );
    vec2 r = vec2( ( vFlow.x - uWater * 2.5 ) * 1.7 + 4.3, vFlow.y * 9.0 + 1.9 );
    float n = wNoise( q ) * 0.55 + wNoise( r ) * 0.45;
    w = vec2( ( n - 0.5 ) * 0.2, 0.55 * smoothstep( 0.45, 0.75, n ) * wClear( r ) + 0.5 * smoothstep( 0.5, 0.0, vFlow.z + ( n - 0.5 ) * 0.5 ) );
  }`),
    )}`;
  };
  m.customProgramCacheKey = () => 'water-flow';
}
/** 大片的水（湖、河、海）：波紋多細（每公尺幾格）、整片往哪裡漂（東、北，公尺／秒） */
export function drifting<M extends THREE.Material>(m: M, size: number, east = 0, north = 0): M {
  const u = { value: new THREE.Vector3(east, -north, size) };
  m.onBeforeCompile = (sh) => {
    sh.uniforms.uWater = now;
    sh.uniforms.uDrift = u;
    sh.vertexShader = `varying vec2 vStill;\n${sh.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\n  vStill = ( modelMatrix * vec4( transformed, 1.0 ) ).xz;')}`;
    // 近看有小的、遠看有大的
    sh.fragmentShader = `uniform vec3 uDrift;\nvarying vec2 vStill;\n${NOISE}\n${sh.fragmentShader.replace(
      '#include <color_fragment>',
      paint(`vec2 q = ( vStill - uDrift.xy * uWater ) * uDrift.z;
  w = wWind( q ) + 0.7 * wWind( q * 0.27 + 17.0 );`),
    )}`;
  };
  m.customProgramCacheKey = () => 'water-drift';
  return m;
}
