# Made at build time by the image's own Blender (Dockerfile):
#   blender -b --factory-startup --python prefs.py -- <folder>   (not --offline-mode: it makes use_online_access read-only)
# writes <folder>/userpref.blend (the learner's preferences) and <folder>/startup.blend (the file a new session opens).
# noema-blender copies both to ~/.config/blender/<major.minor>/config/ when they are absent.
import os
import sys

import bpy

out = sys.argv[sys.argv.index("--") + 1]
home = "/home/learner"
prefs = bpy.context.preferences

# autosave every 2 minutes into the learner's home (never /tmp: it is the same tmpfs, but the folder is easy to find)
prefs.filepaths.use_auto_save_temporary_files = True
prefs.filepaths.auto_save_time = 2
prefs.filepaths.temporary_directory = home + "/.noema/blender-autosave/"
prefs.filepaths.use_load_ui = True
# a script inside a .blend file never runs on its own (the learner can't be handed a file that runs code)
prefs.filepaths.use_scripts_auto_execute = False
# no splash, no online access (extensions, update checks); the GPU backend matches --gpu-backend opengl
prefs.view.show_splash = False
prefs.system.use_online_access = False
prefs.extensions.use_online_access_handled = True
prefs.system.gpu_backend = "OPENGL"
# llvmpipe draws on the CPU: no multisampled viewport anti-aliasing (FXAA is a cheap pass)
prefs.system.viewport_aa = "FXAA"
# the shipped preferences stay as shipped unless the learner saves them on purpose
prefs.use_preferences_save = False

bpy.ops.wm.save_userpref()
src = os.path.join(bpy.utils.user_resource("CONFIG"), "userpref.blend")
with open(src, "rb") as f, open(os.path.join(out, "userpref.blend"), "wb") as g:
    g.write(f.read())

# the start file: the factory scene with every 3D viewport in Solid shading
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type == "VIEW_3D":
            for space in area.spaces:
                if space.type == "VIEW_3D":
                    space.shading.type = "SOLID"
bpy.ops.wm.save_as_mainfile(filepath=os.path.join(out, "startup.blend"), compress=True, check_existing=False)
print("noema prefs written to", out)
