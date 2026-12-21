import os

Import("env")

sketch_dir = env.GetProjectOption("custom_sketch_dir", "")
if sketch_dir:
    abs_sketch_dir = os.path.abspath(os.path.join(env.subst("$PROJECT_DIR"), sketch_dir))
    env.Replace(PROJECT_SRC_DIR=abs_sketch_dir, SRC_FILTER=["+<*>"])
