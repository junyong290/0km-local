"""Check editable data blocks and their correspondence to the local model sheets."""
from pathlib import Path
import bpy, json
root=Path(__file__).resolve().parents[2]
kinds=json.loads(Path(__file__).with_name('figure-sheet.json').read_text())['rows']
for id in kinds:
    with bpy.data.libraries.load(str(root/'work/figure22/library'/(id+'.blend'))) as (source,target):
        assert not source.images and not source.texts and not source.scenes and not source.sounds
        assert len(source.actions)==18 and len(source.armatures)==1
        assert 'Silhouette '+id in source.collections
        meta=json.loads((root/'work/figure22/build'/(id+'.json')).read_text())
        assert len(source.meshes)==len(meta['parts'])
    with bpy.data.libraries.load(str(root/'assets/blender/figures-22'/(id+'.blend'))) as (source,target):
        assert len(source.cameras)==6
        assert id+'.png' in source.images
        assert set('Sheet '+name for name in ['front','side','back']).issubset(source.objects)
        print('Reviewed',id,len(source.meshes),'parts')
