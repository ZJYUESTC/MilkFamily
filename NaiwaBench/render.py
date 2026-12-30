"""Run only reviewed, trusted Blender code in an isolated environment."""
from pathlib import Path
import sys,json,importlib.util
import bpy
root=Path(__file__).resolve().parent
args=sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else sys.argv[1:]
task,folder=args
t=next(t for t in json.loads((root/'tasks.json').read_text('utf8')) if t['id']==task)
d=Path(folder).resolve()
spec=importlib.util.spec_from_file_location('solution',d/(task+'.py'))
module=importlib.util.module_from_spec(spec)
bpy.ops.wm.read_factory_settings(use_empty=True)
spec.loader.exec_module(module)
s=bpy.context.scene
module.build(s,t['frames'],24)
if not s.camera or not any(o.type=='MESH' and not o.hide_render for o in s.objects):
    raise ValueError('Expected camera and mesh')
s.frame_start=1;s.frame_end=t['frames'];s.frame_step=1
r=s.render;r.fps=24;r.fps_base=1;r.resolution_percentage=100
w,h=t['size'];r.resolution_x,r.resolution_y=[2*round(v*320/max(w,h)) for v in (w,h)]
r.pixel_aspect_x=r.pixel_aspect_y=1;r.use_border=False;r.film_transparent=False
r.engine='CYCLES';s.cycles.samples=8;s.cycles.use_denoising=True
r.image_settings.file_format='FFMPEG';r.ffmpeg.format='MPEG4';r.ffmpeg.codec='H264';r.ffmpeg.audio_codec='NONE'
r.filepath=str(d/(task+'.mp4'));s.frame_set(1)
bpy.ops.wm.save_as_mainfile(filepath=str(d/(task+'.blend')))
if bpy.ops.render.render(animation=True)!={'FINISHED'}:raise RuntimeError('render failed')
