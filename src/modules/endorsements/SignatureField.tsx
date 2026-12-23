import { useRef, useState } from 'react';
import { Image, Modal, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { WebView } from 'react-native-webview';

import { Button, Row, useColors } from '@/modules/ui';

/**
 * Draw a signature with a finger or Apple Pencil. It opens full screen, so strokes don't scroll the
 * form or pull a sheet down. The result is a PNG data URL within the server's limits (200 KB, 2000 px).
 */
export function SignatureField({ value, onChange, label }: { value: string | null; onChange: (png: string | null) => void; label: string }) {
  const c = useColors();
  const insets = useSafeAreaInsets();
  const web = useRef<WebView<object>>(null);
  const [open, setOpen] = useState(false);
  const [drawn, setDrawn] = useState(false);

  const start = () => {
    setDrawn(false);
    setOpen(true);
  };

  return (
    <View style={{ gap: 6 }}>
      <Text style={[styles.label, { color: c.muted }]}>{label}</Text>
      <Pressable accessibilityRole="button" accessibilityLabel={value ? `${label}: signed. Tap to sign again` : `${label}: tap to sign`} onPress={start} style={[styles.box, { borderColor: c.border }]}>
        {value ? <Image source={{ uri: value }} style={styles.image} resizeMode="contain" /> : <Text style={styles.hint}>Tap to sign</Text>}
      </Pressable>

      <Modal visible={open} animationType="slide" presentationStyle="fullScreen" supportedOrientations={['portrait', 'landscape']} onRequestClose={() => setOpen(false)}>
        <View style={[styles.sheet, { backgroundColor: c.background, paddingTop: insets.top + 12, paddingBottom: insets.bottom + 12, paddingLeft: insets.left + 16, paddingRight: insets.right + 16 }]}>
          <Text style={[styles.title, { color: c.text }]}>{label}</Text>
          <View style={[styles.pad, { borderColor: c.border }]}>
            <WebView
              ref={web}
              source={{ html: PAD_HTML }}
              originWhitelist={['*']}
              scrollEnabled={false}
              bounces={false}
              overScrollMode="never"
              startInLoadingState
              renderLoading={() => (
                <View style={styles.loading}>
                  <Text style={styles.hint}>Loading…</Text>
                </View>
              )}
              onMessage={(e) => {
                const m = e.nativeEvent.data;
                if (m === 'drawn') setDrawn(true);
                else if (m === 'empty') setDrawn(false);
                else if (m.startsWith('data:image/png;base64,')) {
                  onChange(m);
                  setOpen(false);
                }
              }}
            />
          </View>
          <Row style={{ justifyContent: 'flex-end' }}>
            <Button title="Cancel" variant="secondary" onPress={() => setOpen(false)} />
            <Button title="Clear" variant="secondary" disabled={!drawn} onPress={() => web.current?.injectJavaScript('window.padClear();true;')} />
            <Button title="Use signature" disabled={!drawn} onPress={() => web.current?.injectJavaScript('window.padSend();true;')} />
          </Row>
        </View>
      </Modal>
    </View>
  );
}

// Strokes are kept as points: a rotated screen is redrawn instead of cleared, and the picture sent
// is only the signed area, on white, at most 1000 px wide.
const PAD_HTML = `<!DOCTYPE html><html><head><meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no">
<style>html,body{margin:0;height:100%;overflow:hidden;background:#fff;-webkit-user-select:none;user-select:none}
canvas{width:100%;height:100%;display:block;touch-action:none}
#h{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;color:#9aa9bd;font:17px -apple-system,sans-serif;pointer-events:none}</style></head>
<body><canvas id="c"></canvas><div id="h">Sign here</div><script>
var c=document.getElementById('c'),h=document.getElementById('h'),S=[],cur=null,id=null;
var post=function(m){window.ReactNativeWebView.postMessage(m)};
function paint(x,s){x.lineWidth=2.6;x.lineCap='round';x.lineJoin='round';x.strokeStyle='#0b1f3a';x.beginPath();
 var p=s[0];x.moveTo(p[0],p[1]);if(s.length<2)x.lineTo(p[0]+.01,p[1]+.01);
 for(var i=1;i<s.length;i++){var a=s[i-1],b=s[i];x.quadraticCurveTo(a[0],a[1],(a[0]+b[0])/2,(a[1]+b[1])/2)}
 if(s.length>1){var e=s[s.length-1];x.lineTo(e[0],e[1])}x.stroke()}
function draw(){var r=window.devicePixelRatio||1;c.width=c.clientWidth*r;c.height=c.clientHeight*r;var x=c.getContext('2d');x.scale(r,r);S.forEach(function(s){paint(x,s)});h.style.display=S.length?'none':'flex'}
// At most one redraw per frame, so fast strokes keep all their points.
var q=0;function later(){if(!q)q=requestAnimationFrame(function(){q=0;draw()})}
c.addEventListener('pointerdown',function(e){if(id!==null)return;e.preventDefault();id=e.pointerId;cur=[[e.clientX,e.clientY]];S.push(cur);later()});
c.addEventListener('pointermove',function(e){if(e.pointerId!==id)return;e.preventDefault();var l=e.getCoalescedEvents?e.getCoalescedEvents():[e];if(!l.length)l=[e];l.forEach(function(p){cur.push([p.clientX,p.clientY])});later()});
function up(e){if(e.pointerId!==id)return;id=null;cur=null;post('drawn')}
c.addEventListener('pointerup',up);c.addEventListener('pointercancel',up);
document.addEventListener('touchmove',function(e){e.preventDefault()},{passive:false});
window.addEventListener('resize',draw);
window.padClear=function(){S=[];draw();post('empty')};
window.padSend=function(){if(!S.length)return;var a=1e9,b=1e9,m=-1e9,n=-1e9;S.forEach(function(s){s.forEach(function(p){a=Math.min(a,p[0]);b=Math.min(b,p[1]);m=Math.max(m,p[0]);n=Math.max(n,p[1])})});
 a-=12;b-=12;var w=Math.max(m+12-a,40),t=Math.max(n+12-b,40),k=Math.min(2,1000/w,600/t);var o=document.createElement('canvas');o.width=Math.round(w*k);o.height=Math.round(t*k);
 var x=o.getContext('2d');x.fillStyle='#fff';x.fillRect(0,0,o.width,o.height);x.scale(k,k);x.translate(-a,-b);S.forEach(function(s){paint(x,s)});post(o.toDataURL('image/png'))};
draw();
</script></body></html>`;

const styles = StyleSheet.create({
  label: { fontSize: 13, fontWeight: '600' },
  // White in dark mode too: signatures are dark ink.
  box: { height: 96, borderRadius: 10, borderWidth: 1, borderStyle: 'dashed', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', padding: 8 },
  image: { width: '100%', height: '100%' },
  hint: { fontSize: 16, color: '#5b6b82' },
  loading: { ...StyleSheet.absoluteFill, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fff' },
  sheet: { flex: 1, gap: 12 },
  title: { fontSize: 20, fontWeight: '700' },
  pad: { flex: 1, maxHeight: 420, borderRadius: 12, borderWidth: 1, overflow: 'hidden', backgroundColor: '#fff' },
});
