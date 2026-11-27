#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

mod model_client;
mod prompt_debug;
mod quick_commands;
mod task_list;

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            quick_commands::setup(app)?;
            prompt_debug::setup(app)?;
            task_list::setup(app)?;
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            quick_commands::qc_load,
            quick_commands::qc_update,
            quick_commands::qc_scan,
            quick_commands::qc_pick_shell,
            quick_commands::qc_create_tab,
            quick_commands::qc_submit,
            quick_commands::qc_delete_queue,
            quick_commands::qc_interrupt,
            quick_commands::qc_close_tab,
            prompt_debug::pd_load,
            prompt_debug::pd_save,
            prompt_debug::pd_run,
            prompt_debug::pd_stop,
            task_list::tl_load,
            task_list::tl_mutate,
            task_list::tl_load_config,
            task_list::tl_save_config,
            task_list::tl_search,
            task_list::tl_recognize_line,
            task_list::tl_recognize_capture,
            task_list::tl_confirm_capture,
            task_list::tl_cancel_capture,
        ])
        .on_window_event(quick_commands::on_window_event)
        .build(tauri::generate_context!())
        .expect("工具箱启动失败");
    app.run(|app, event| quick_commands::on_run_event(app, &event));
}
