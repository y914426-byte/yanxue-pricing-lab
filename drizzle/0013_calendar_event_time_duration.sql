-- 新增日历活动的开始时间与持续时长字段（支持单日多场活动按时间排序）
ALTER TABLE learning_calendar_events ADD COLUMN start_time TEXT NOT NULL DEFAULT '09:00';
ALTER TABLE learning_calendar_events ADD COLUMN duration TEXT NOT NULL DEFAULT '2小时';
