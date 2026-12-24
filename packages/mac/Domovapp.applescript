-- Иконата: отваря страницата в браузъра, при първо влизане с попълнен код.
set address to ""
repeat 20 times
	try
		set address to do shell script "/usr/local/bin/domovapp adres"
		exit repeat
	on error
		delay 1
	end try
end repeat
if address is "" then
	display dialog "Domovapp Server не отговаря. Рестартирайте компютъра или пуснете в Terminal:" & return & return & "sudo domovapp pusni" with title "Domovapp" buttons {"Добре"} default button 1 with icon caution
else
	open location address
end if
